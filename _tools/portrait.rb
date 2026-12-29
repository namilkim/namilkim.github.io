# frozen_string_literal: true

# Makes smaller WebP copies of the portrait for the home page. The source photo is only read.
# Without an encoder the page keeps using the source photo. --require turns that into an error.
#   ruby _tools/portrait.rb [--require]

require 'fileutils'

ROOT = File.expand_path('..', __dir__)
SOURCE = File.join(ROOT, 'assets/media/prof_pic.jpg')
TARGET = File.join(ROOT, 'assets/media/generated')
WIDTHS = [330, 660].freeze # The widest display size and its double. _includes/portrait.html uses both.

abort "Portrait not found: #{SOURCE}" unless File.file?(SOURCE)

paths = ENV['PATH'].to_s.split(File::PATH_SEPARATOR)
encoder = %w[cwebp magick convert].find do |name|
  paths.any? { |path| File.file?(File.join(path, name)) && File.executable?(File.join(path, name)) }
end

unless encoder
  message = 'No WebP encoder (cwebp or ImageMagick). The page will use the source photo.'
  ARGV.include?('--require') ? abort(message) : puts(message)
  exit
end

FileUtils.mkdir_p(TARGET)
WIDTHS.each do |width|
  output = File.join(TARGET, "prof_pic-#{width}.webp")
  draft = File.join(TARGET, "draft-#{width}.webp")
  # Keep the color profile and drop other metadata.
  command =
    if encoder == 'cwebp'
      ['cwebp', '-quiet', '-q', '82', '-metadata', 'icc', '-resize', width.to_s, '0', SOURCE, '-o', draft]
    else
      [encoder, SOURCE, '-resize', "#{width}x", '-quality', '82', '+profile', '!icc,*', draft]
    end
  unless system(*command) && File.size?(draft)
    FileUtils.rm_f(draft)
    abort "#{encoder} could not make the #{width}px portrait."
  end
  FileUtils.mv(draft, output)
  puts "#{File.basename(output)}: #{File.size(output) / 1024} KB (source #{File.size(SOURCE) / 1024} KB)"
end
