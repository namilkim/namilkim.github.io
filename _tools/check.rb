# frozen_string_literal: true

# Checks the source files before a build and the finished site after it.
#   bundle exec ruby _tools/check.rb source
#   bundle exec ruby _tools/check.rb site [_site] [--baseurl /subpath]
# Nothing is changed. The exit status is 1 if an error is found.

require 'date'
require 'json'
require 'open3'
require 'yaml'

Encoding.default_external = Encoding::UTF_8

ROOT = File.expand_path('..', __dir__)
ON_CI = ENV['CI'] == 'true'
PAPER_FIELDS = %w[
  id aliases title selected year authors journal korean_journal url doi_url awards presentations
  notes abstract managerial_label managerial_abstract
].freeze
ERRORS = []

def error(message)
  ERRORS << message
end

def note(message)
  puts "note: #{message}"
end

def blank?(value)
  value.nil? || value == [] || value.to_s.strip.empty?
end

def web?(value)
  value.to_s.match?(%r{\Ahttps?://\S+\z})
end

def source_path(name)
  File.join(ROOT, name)
end

def load_yaml(name)
  YAML.safe_load(File.read(source_path(name)), permitted_classes: [Date, Time], aliases: true)
end

def repeated(values)
  values.group_by(&:itself).select { |_, group| group.size > 1 }.keys
end

def research
  @research ||= load_yaml('_data/research.yml')
end

def published
  research['published'] || []
end

def in_progress
  research['in_progress'] || []
end

# Source ----------------------------------------------------------------------------------------

def check_papers
  %w[published in_progress].each do |list|
    error("research.yml: #{list} must be a list. Write \"#{list}: []\" if it is empty.") unless research[list].is_a?(Array)
  end

  (published + in_progress).each do |paper|
    name = paper['id'] || paper['title'] || 'a paper without id and title'
    %w[id title authors].each { |field| error("#{name}: #{field} is missing") if blank?(paper[field]) }
    unless paper['authors'].is_a?(Array) && paper['authors'].all? { |a| a.is_a?(String) && !a.strip.empty? }
      error("#{name}: authors must be a list of names")
    end
    %w[selected korean_journal].each do |key|
      error("#{name}: #{key} must be true or false without quotes") if paper.key?(key) && ![true, false].include?(paper[key])
    end
    (paper.keys - PAPER_FIELDS).each { |field| error("#{name}: unknown field #{field}") }
    unless paper['id'].to_s.match?(/\Apaper-[a-z0-9]+(?:-[a-z0-9]+)*\z/)
      error("#{name}: id must look like paper-short-name-2027 (lowercase letters, digits, hyphens)")
    end
    %w[url doi_url].each { |field| error("#{name}: #{field} is not a web address") if paper[field] && !web?(paper[field]) }
    (paper['awards'] || []).each do |award|
      error("#{name}: an award needs status Winner or Finalist") unless %w[Winner Finalist].include?(award['status'])
      error("#{name}: an award has no name") if blank?(award['name'])
    end
    (paper['presentations'] || []).each do |talk|
      error("#{name}: a presentation needs a numeric year") unless talk['year'].is_a?(Integer)
      error("#{name}: a presentation has no event") if blank?(talk['event'])
    end
    (paper['notes'] || []).each do |item|
      error("#{name}: a note needs label and text") if blank?(item['label']) || blank?(item['text'])
    end
  end

  published.each do |paper|
    name = paper['id']
    year = paper['year']
    error("#{name}: year must be a number such as 2027") unless year.is_a?(Integer) && year.between?(1990, Date.today.year + 2)
    %w[journal url].each { |field| error("#{name}: #{field} is missing") if blank?(paper[field]) }
    error("#{name} has no abstract") if blank?(paper['abstract'])
  end
  in_progress.each do |paper|
    %w[year journal selected].each do |field|
      error("#{paper['id']}: #{field} belongs to published papers. Move the record to published.") if paper.key?(field)
    end
  end
  error('research.yml: no paper has selected: true') if published.none? { |paper| paper['selected'] }
end

def check_addresses
  papers = published + in_progress
  ids = papers.map { |paper| paper['id'] }
  aliases = papers.flat_map { |paper| (paper['aliases'] || []).map { |old| [old, paper['id']] } }
  repeated(ids + aliases.map(&:first)).each { |value| error("research.yml: #{value} is used more than once") }

  File.readlines(source_path('_tools/permanent-ids.txt'), chomp: true).each do |line|
    next if line.empty? || line.start_with?('#')

    id, old = line.split
    error("#{id}: this permanent address is missing from research.yml") unless ids.include?(id)
    error("#{old}: this old anchor no longer leads to #{id}") if old && !aliases.include?([old, id])
  end
end

def check_topics
  topics = load_yaml('_data/topics.yml')
  error("topics.yml: expected 4 questions, found #{topics.size}") unless topics.size == 4
  repeated(topics.map { |topic| topic['id'] }).each { |id| error("topics.yml: #{id} is used more than once") }
  chosen = topics.flat_map { |topic| Array(topic['papers']).map { |entry| entry['id'] } }
  repeated(chosen).each { |id| error("topics.yml: #{id} is linked more than once") }
  topics.each do |topic|
    name = "topics.yml, #{topic['id']}"
    %w[id heading question art agenda papers].each { |field| error("#{name}: #{field} is missing") if blank?(topic[field]) }
    error("#{name}: the drawing _includes/diagram-#{topic['id']}.html is missing") unless File.file?(source_path("_includes/diagram-#{topic['id']}.html"))
    (topic['papers'] || []).each do |entry|
      paper = published.find { |item| item['id'] == entry['id'] }
      error("#{name}: #{entry['id']} is not a published paper") unless paper
      error("#{name}: #{entry['id']} has no abstract to link to") if paper && blank?(paper['abstract'])
      error("#{name}: #{entry['id']} has no finding") if blank?(entry['finding'])
    end
  end
end

def jpeg_size(path)
  File.open(path, 'rb') do |io|
    return nil unless io.read(2) == "\xFF\xD8".b

    while (byte = io.getbyte)
      next unless byte == 0xFF

      marker = io.getbyte
      marker = io.getbyte while marker == 0xFF
      return nil if marker.nil?
      next if marker.zero? || marker.between?(0xD0, 0xD9)

      length = io.read(2).to_s.unpack1('n')
      return nil if length.nil?

      if marker.between?(0xC0, 0xCF) && ![0xC4, 0xC8, 0xCC].include?(marker)
        _, height, width = io.read(5).unpack('Cnn')
        return [width, height]
      end
      io.seek(length - 2, IO::SEEK_CUR)
    end
  end
  nil
end

def check_pdf(path, person)
  return error("#{path}: the CV is missing") unless File.file?(path)
  return error("#{path}: this is not a PDF file") unless File.binread(path, 5) == '%PDF-'

  text, result = Open3.capture2('pdftotext', path, '-')
  text = text.scrub.gsub(/\s+/, ' ')
  readable = result.success? && text.include?(person) && text.length > 500
  error("#{path}: the text cannot be extracted, so the Reading view would not work") unless readable
rescue Errno::ENOENT
  message = 'pdftotext is not installed, so the CV text was not checked'
  ON_CI ? error(message) : note(message)
end

def check_profile
  profile = load_yaml('_data/profile.yml')
  %w[name role department department_url university email bio research_fields journals portrait cv_pdf lab profiles].each do |field|
    error("profile.yml: #{field} is missing") if blank?(profile[field])
  end
  return if %w[portrait cv_pdf profiles].any? { |field| blank?(profile[field]) }

  %w[name acronym url_en url_ko].each { |field| error("profile.yml: lab #{field} is missing") if blank?(profile.dig('lab', field)) }
  error('profile.yml: email is not an address') unless profile['email'].to_s.match?(/\A[^@\s]+@[^@\s]+\.[^@\s]+\z/)
  links = profile['profiles'].flat_map { |group| group['links'] }
  links.each { |link| error("profile.yml: #{link['label']} has no web address") unless web?(link['url']) }
  unless profile['profiles'].first['links'].any? { |link| link['label'] == 'Google Scholar' }
    error('profile.yml: Google Scholar must be in the first group of profiles')
  end

  portrait = profile['portrait']
  photo = source_path(portrait['source'])
  size = File.file?(photo) ? jpeg_size(photo) : nil
  if size.nil?
    error("#{portrait['source']}: the source photo is missing or is not a JPEG file")
  elsif size.first < 660
    note("#{portrait['source']} is narrower than 660 pixels. Check sharpness on high-density displays.")
  end

  pdfs = Dir.glob(source_path('assets/pdf/*')).select { |file| File.extname(file).downcase == '.pdf' }
  error("assets/pdf must hold one CV file, found #{pdfs.size}") unless pdfs.size == 1
  check_pdf(source_path(profile['cv_pdf']), profile['name'])
end

# Built site ------------------------------------------------------------------------------------

class Site
  attr_reader :pages

  def initialize(folder, baseurl)
    require 'nokogiri'
    @folder = File.expand_path(folder)
    @baseurl = baseurl.to_s.chomp('/')
    @domain = load_yaml('_config.yml')['url'].chomp('/')
    abort "No built site in #{@folder}. Run bundle exec jekyll build first." unless File.file?(File.join(@folder, 'index.html'))

    @files = Dir.glob('**/*', File::FNM_DOTMATCH, base: @folder).select { |name| File.file?(File.join(@folder, name)) }
    @pages = @files.grep(/\.html\z/).to_h { |name| [name, Nokogiri::HTML5.parse(read(name))] }
  end

  def read(name)
    File.read(File.join(@folder, name))
  end

  def ids(name)
    pages[name].css('[id]').map { |element| element['id'] }
  end

  # Returns [file, fragment], or nil for an address on another site.
  def locate(address, from)
    address = address.delete_prefix(@domain) if address == @domain || address.start_with?("#{@domain}/")
    return nil if address.match?(%r{\A(?:[a-z][a-z0-9+.-]*:|//)}i)

    path, fragment = address.split('#', 2)
    path = path.to_s.sub(/\?.*\z/, '')
    return [from, fragment] if path.empty?

    if path.start_with?('/')
      return [nil, fragment] unless path == @baseurl || path.start_with?("#{@baseurl}/")

      name = path.delete_prefix(@baseurl).delete_prefix('/')
    else
      name = File.join(File.dirname(from), path).delete_prefix('./')
    end
    name = "#{name}index.html" if name.empty? || name.end_with?('/')
    [@files.include?(name) ? name : nil, fragment]
  end

  def follow(address, from)
    target = locate(address, from)
    return if target.nil?

    file, fragment = target
    if file.nil?
      error("#{from}: #{address} leads nowhere")
    elsif !blank?(fragment) && pages.key?(file) && !ids(file).include?(fragment)
      error("#{from}: #{address} has no matching section")
    end
  end

  def check_files
    private_files = @files.grep(%r{\A(?:README|Gemfile|_)|(?:\A|/)\.(?!nojekyll\z)|\.(?:rb|ya?ml|md|lock|sh)\z})
    error("source files were published: #{private_files.join(', ')}") if private_files.any?

    profile = load_yaml('_data/profile.yml')
    [profile['cv_pdf'], profile['portrait']['source']].each do |path|
      copy = File.join(@folder, path)
      same = File.file?(copy) && File.binread(copy) == File.binread(source_path(path))
      error("#{path}: the published copy differs from the source") unless same
    end
  end

  def check_pages
    pages.each do |name, page|
      repeated(ids(name)).each { |id| error("#{name}: id #{id} is used more than once") }
      error("#{name}: expected one h1") unless page.css('h1').size == 1
      error("#{name}: the title is empty") if blank?(page.at_css('title')&.text)
      error("#{name}: the description is empty") if blank?(page.at_css('meta[name="description"]')&.[]('content'))
      error("#{name}: Google site verification is missing") unless page.at_css('meta[name="google-site-verification"]')
      page.css('a[href], link[href]').each { |element| follow(element['href'], name) }
      page.css('img[src], script[src]').each { |element| follow(element['src'], name) }
      page.css('[srcset]').each do |element|
        element['srcset'].split(',').each { |part| follow(part.split.first, name) }
      end
    end
    read('sitemap.xml').scan(%r{<loc>(.*?)</loc>}).flatten.each { |address| follow(address, 'sitemap.xml') }
  end

  def check_research
    everything = published + in_progress
    lists = {
      'research/index.html' => published.select { |paper| paper['selected'] },
      'research/all/index.html' => everything,
      'research/work-in-progress/index.html' => in_progress
    }
    lists.each do |name, papers|
      page = pages[name]
      next error("#{name} was not built") unless page

      shown = page.css('article.pub').map { |element| element['id'] }
      error("#{name}: the papers differ from research.yml") unless shown.sort == papers.map { |paper| paper['id'] }.sort
      count = page.at_css('.filter a[aria-current] .count')&.text
      error("#{name}: the tab says #{count}, the list has #{papers.size}") unless count == papers.size.to_s
    end

    forward = pages['publications/index.html']&.at_css('#paper-routes')
    return error('publications/index.html: the forwarding data is missing') unless forward

    routes = JSON.parse(forward.text)
    everything.flat_map { |paper| paper['aliases'] || [] }.each do |old|
      id = routes['aliases'][old]
      list = routes['lists'].values.find { |item| item['ids'].include?(id) }
      list ? follow("#{list['url']}##{id}", 'publications/index.html') : error("#{old}: the old anchor leads nowhere")
    end
  end

  def check_home
    topics = load_yaml('_data/topics.yml')
    questions = pages['index.html'].css('details.ask')
    error('index.html: the four questions are not all present') unless questions.map { |item| item['id'] } == topics.map { |topic| topic['id'] }
    error('index.html: a question is open at first') if questions.any? { |item| item.key?('open') }
    links = questions.css('.citation a')
    expected = topics.sum { |topic| topic['papers'].size }
    error("index.html: expected #{expected} abstract links, found #{links.size}") unless links.size == expected
    links.each do |link|
      file, id = locate(link['href'], 'index.html')
      paper = pages[file]&.css('article.pub')&.find { |item| item['id'] == id }
      error("index.html: #{link['href']} does not open an abstract") unless paper&.at_css('details.more')
    end
  end

  def check_cv
    page = pages['cv/index.html']
    return error('cv/index.html was not built') unless page

    error('cv/index.html: the PDF must open in the page viewer, not in an embedded object') if page.at_css('object, embed, iframe')
    error('cv/index.html: the link to the original PDF is missing') unless page.at_css('a.cv-open[href$=".pdf"]')
  end

  def check
    check_files
    check_pages
    check_research
    check_home
    check_cv
  end
end

# ------------------------------------------------------------------------------------------------

options = ARGV.dup
position = options.index('--baseurl')
baseurl = position ? options.slice!(position, 2)[1] : load_yaml('_config.yml')['baseurl']
mode, folder = options

case mode
when 'source'
  check_papers
  check_addresses
  check_topics
  check_profile
when 'site'
  Site.new(folder || source_path('_site'), baseurl).check
else
  abort 'Usage: ruby _tools/check.rb source | site [folder] [--baseurl /subpath]'
end

if ERRORS.empty?
  puts "#{mode}: no errors (#{published.size} published, #{in_progress.size} in progress)"
else
  warn ERRORS.uniq.map { |message| "error: #{message}" }
  exit 1
end
