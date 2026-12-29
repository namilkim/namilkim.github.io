(() => {
'use strict';
/* paper-routes.html lists the papers on each Research list and the anchors of the previous site. */
const data = document.getElementById('paper-routes');
const routes = data && JSON.parse(data.textContent);
const aliases = new Map(Object.entries(routes ? routes.aliases : {}));
const listOf = id => Object.keys(routes.lists).find(name => routes.lists[name].ids.includes(id));
const research = document.querySelector('.research[data-view]');
const forward = document.querySelector('[data-forward]');
const anchor = () => {
  try { return decodeURIComponent(location.hash.slice(1)); } catch { return ''; }
};

/* The address this visit belongs to, or nothing if it is already there. */
function destination() {
  if (!routes) return;
  const url = new URL(location.href);
  const asked = anchor();
  const id = aliases.get(asked) || asked;
  const home = listOf(id);
  const here = research ? research.dataset.view : '';
  let view = here;
  /* ?list= was used before Research was split into static pages. */
  if (here && here !== 'all') {
    const list = url.searchParams.get('list');
    if (list === 'progress') view = 'progress';
    if (list === 'all' || list === 'published') view = 'all';
  }
  if (home && view !== 'all') view = home;
  if (!home && here && asked.startsWith('paper-')) view = 'all';
  if (!view && forward) view = forward.dataset.forward;
  if (view === here && id === asked) return;
  if (view !== here) {
    url.pathname = routes.lists[view].url;
    url.searchParams.delete('list');
  }
  if (home) url.hash = id;
  return url.href;
}

/* Open the question or the abstract named in the address. */
function reveal() {
  const id = anchor();
  const row = id && document.getElementById(id);
  if (!row) return;
  if (row.matches('details.ask')) row.open = true;
  if (row.matches('article.pub')) {
    const text = row.querySelector('details.more');
    if (text) text.open = true;
  }
}

function visit() {
  const next = destination();
  if (next) location.replace(next);
  else reveal();
}
window.addEventListener('hashchange', visit);
visit();
})();
