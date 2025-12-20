module.exports = {
  content: ["_site/**/*.html", "_site/**/*.js"],
  css: ["_site/assets/css/*.css"],
  output: "_site/assets/css/",
  skippedContentGlobs: ["_site/assets/**/*.html"],
  safelist: {
    standard: [/^language-/, /^highlight/, /^rouge/, /^katex/],
    deep: [/modal/, /dropdown/, /tooltip/, /popover/],
    greedy: [/data-bs-/, /show$/],
  },
};
