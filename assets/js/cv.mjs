// The original PDF is the only content source. Both views are drawn from it in the browser with the
// PDF.js copy in assets/lib/pdfjs. Production and local preview behave the same way.
const viewer = document.querySelector('[data-pdf-viewer]');
const find = selector => viewer.querySelector(selector);
const status = find('.cv-status');
const scroller = find('.cv-scroll');
const stack = find('.cv-pages');
const toolbar = find('.cv-tools');
const source = find('.cv-open');
const article = find('.cv-reader');
const row = find('.cv-manual');
const readButton = find('[data-mode="read"]');
const pdfButton = find('[data-mode="pdf"]');
const head = document.querySelector('body > header');
const levels = [1, 1.25, 1.5, 2, 2.5, 3];
const pages = [];
let zoom = 0, current = 0, lastWidth = 0;
let pdfjs, frame, timer;

function failure(error) {
  console.error('CV preview:', error);
  viewer.setAttribute('aria-busy','false');
  status.textContent = 'The preview could not load. Select Original PDF to read the original.';
  status.hidden = false;
}
function info() {
  if (scroller.hidden || !pages.length) return;
  const {bottom} = toolbar.getBoundingClientRect();
  const line = bottom + Math.max(0, innerHeight - bottom) * .34;
  let index = 0;
  for (const [i, entry] of pages.entries()) {
    if (entry.box.getBoundingClientRect().top > line) break;
    index = i;
  }
  if (scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2) {
    index = pages.length - 1;
  }
  const text = (index + 1) + ' / ' + pages.length;
  if (find('.cv-count').textContent !== text) find('.cv-count').textContent = text;
  current = index;
  find('[data-step="-1"]').disabled = !current;
  find('[data-step="1"]').disabled = current === pages.length - 1;
}
function maxZoom() {
  return scroller.clientWidth > 800 ? 3 : levels.length - 1;
}
function controls() {
  const label = Math.round(levels[zoom] * 100) + '%';
  find('.cv-fit').textContent = label;
  find('.cv-fit').setAttribute('aria-label', label + ', reset to fit width');
  find('[data-zoom="-1"]').disabled = zoom === 0;
  find('[data-zoom="1"]').disabled = zoom === maxZoom();
}
function metrics() {
  viewer.style.setProperty('--head', head.getBoundingClientRect().height + 'px');
}
function resize() {
  if (scroller.hidden) return;
  metrics();
  const base = Math.min(scroller.clientWidth, parseFloat(getComputedStyle(viewer).getPropertyValue('--sheet')));
  if (!base) return;
  zoom = Math.min(zoom, maxZoom());
  stack.style.width = Math.round(base * levels[zoom]) + 'px';
  if (lastWidth !== base) {
    scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2;
    lastWidth = base;
  }
  controls();
  info();
  clearTimeout(timer);
  timer = setTimeout(drawVisible, 65);
}
function changeZoom(delta) {
  const pivot = toolbar.getBoundingClientRect().bottom;
  const box = pages[current].box;
  const before = box.getBoundingClientRect();
  const y = Math.max(0, (pivot - before.top) / before.height);
  const x = (scroller.scrollLeft + scroller.clientWidth / 2) / scroller.scrollWidth;
  zoom = delta === 0 ? 0 : Math.max(0, Math.min(maxZoom(), zoom + delta));
  resize();
  const after = box.getBoundingClientRect();
  if (y) window.scrollBy(0, after.top + y * after.height - pivot);
  scroller.scrollLeft = scroller.scrollWidth * x - scroller.clientWidth / 2;
  info();
}
function addLinks(annotations, viewport, surface) {
  const [a,b,c,d,e,f] = viewport.transform;
  const point = (x,y) => [a*x+c*y+e, b*x+d*y+f];
  for (const note of annotations) {
    if (!note.url || !/^(https?:|mailto:)/i.test(note.url)) continue;
    if (note.rect?.length !== 4) continue;
    const [left,bottom,right,top] = note.rect;
    const [x1,y1] = point(left,bottom), [x2,y2] = point(right,top);
    const link = document.createElement('a');
    link.href = note.url;
    link.setAttribute('aria-label', note.url.replace(/^mailto:/i,''));
    if (/^https?:/i.test(note.url)) {link.target = '_blank'; link.rel = 'noopener noreferrer'}
    const px = x => (100 * x / viewport.width) + '%', py = y => (100 * y / viewport.height) + '%';
    Object.assign(link.style, {left:px(Math.min(x1,x2)),top:py(Math.min(y1,y2)),
      width:px(Math.abs(x2-x1)),height:py(Math.abs(y2-y1))});
    surface.append(link);
  }
}
async function paint(entry) {
  const {page,box} = entry;
  const width = box.clientWidth;
  if (!width) return;
  const view = page.getViewport({scale:width / entry.size.width});
  // Supersample thin type at phone widths; keep a bound on per-page memory at high zoom.
  const pixels = Math.min(Math.max(window.devicePixelRatio || 1, 2, Math.min(3, 1600 / width)),
    Math.sqrt(8000000 / (view.width * view.height)), 4096 / Math.max(view.width,view.height));
  const signature = width + '/' + pixels;
  if (entry.signature === signature) return;
  entry.signature = signature;
  entry.job?.cancel();
  entry.layer?.cancel();
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = Math.round(view.width * pixels);
  canvas.height = Math.round(view.height * pixels);
  const sx = canvas.width / view.width, sy = canvas.height / view.height;
  const job = entry.job = page.render({canvas, viewport:view, transform:[sx,0,0,sy,0,0],background:'#fff'});
  try {
    await job.promise;
    if (entry.job !== job) return;
    // Use the browser image scaler for fine print. Keep selectable text and
    // annotation layers. Re-render from the PDF on every change of scale.
    const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (entry.job !== job) return;
    let surface = canvas;
    if (png) {
      const image = new Image();
      image.alt = '';
      const url = URL.createObjectURL(png);
      try {
        image.src = url;
        await image.decode();
        surface = image;
      } catch { /* retain the canvas if this browser cannot decode an image */ }
      finally { URL.revokeObjectURL(url); }
    }
    if (entry.job !== job) return;
    box.replaceChildren(surface);
    if (surface !== canvas) canvas.width = canvas.height = 0;
  } catch (error) {
    if (entry.job === job && error.name !== 'RenderingCancelledException') failure(error);
    return;
  }
  // Keep the raster visible even if a future PDF lacks extractable text.
  try {
    const text = document.createElement('div');
    text.className = 'textLayer';
    text.style.setProperty('--total-scale-factor', view.scale * view.userUnit);
    box.append(text);
    const layer = entry.layer = new pdfjs.TextLayer({
      viewport:view, container:text, textContentSource:page.streamTextContent()
    });
    await layer.render();
  } catch (error) {
    if (entry.job === job) console.warn('CV text selection:',error);
  }
  try {
    const annotations = await page.getAnnotations({intent:'display'});
    if (entry.job === job) addLinks(annotations,view,box);
  } catch (error) {
    if (entry.job === job) console.warn('CV links:',error);
  }
}
function drawVisible() {
  for (const entry of pages) if (entry.near) paint(entry).catch(failure);
}
// On phones use the white side margins, only if every page has enough room.
async function phoneFit() {
  if (viewer.clientWidth > 600 || pages.length > 10) return;
  for (const {page,size} of pages) {
    const [left,,right] = page.view;
    if (size.rotation || page.userUnit !== 1) return;
    const inset = (right-left) * .106;
    const {items} = await page.getTextContent();
    const words = items.filter(item => item.str?.trim());
    if (!words.length || words.some(({transform:t,width}) =>
      t[1] || t[2] || t[4] < left + inset || t[4] + width > right - inset)) return;
  }
  levels[1] = 1.2;
  zoom = 1;
}
async function preparePages(pdf) {
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n), size = page.getViewport({scale:1});
    const box = document.createElement('div');
    box.className = 'cv-page';
    box.setAttribute('role','group');
    box.setAttribute('aria-label','Page ' + n + ' of ' + pdf.numPages);
    box.style.aspectRatio = size.width + ' / ' + size.height;
    stack.append(box);
    pages.push({page,size,box,near:n===1});
  }
  try { await phoneFit(); } catch { /* Keep a full-page view when margins are unknown. */ }
  find('.cv-zoom').hidden = false;
  find('.cv-pagination').hidden = pages.length < 2;
  const nearby = new IntersectionObserver(changes => {
    for (const change of changes) {
      const entry = pages.find(p => p.box === change.target);
      entry.near = change.isIntersecting;
    }
    drawVisible();
  },{rootMargin:'75% 0px'});
  for (const entry of pages) nearby.observe(entry.box);
  viewer.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-zoom')) changeZoom(Number(button.dataset.zoom));
    if (button.hasAttribute('data-step')) {
      const dest = pages[current + Number(button.dataset.step)];
      if (dest) window.scrollBy(0, dest.box.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom - 2);
      info();
    }
  });
  window.addEventListener('scroll', () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {frame = 0;info()});
  },{passive:true});
  window.addEventListener('resize', resize);
  window.addEventListener('beforeprint', () => pages.forEach(p => paint(p).catch(failure)));
}

// Desktop opens the PDF pages and small screens open the Reading view, until a visitor chooses.
const compact = matchMedia('(max-width: 820px), (max-width: 1000px) and (pointer: coarse)');
let file, reading, preview, manualMode, active, requested, revision = 0;
const getPDF = () => file ??= (async () => {
  pdfjs = await import('../lib/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../lib/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const response = await fetch(source.href,{cache:'no-cache'});
  if (!response.ok) throw Error('CV '+response.status);
  return pdfjs.getDocument({data:new Uint8Array(await response.arrayBuffer()),isEvalSupported:false}).promise;
})().catch(error => {
  file = undefined;
  throw error;
});

// Both views describe a place as page index plus the fraction of that page. See mark() in reader.mjs.
const edge = () => toolbar.getBoundingClientRect().bottom + 8;
const blocks = () => [...article.querySelectorAll('[data-at]')];
// Keep the exact page offset when the reader switches views twice without scrolling.
let previousPlace;
function place() {
  if (previousPlace && previousPlace.mode === active &&
      Math.abs(previousPlace.y - scrollY) < 2 && previousPlace.width === innerWidth &&
      previousPlace.zoom === zoom) return previousPlace.at;
  if (!active || scrollY < 8) return 0;
  const line = edge();
  let at = 0;
  if (active === 'pdf') {
    for (const [i, {box}] of pages.entries()) {
      const {top,height} = box.getBoundingClientRect();
      if (top > line) break;
      at = i + Math.min(.999, (line - top) / height);
    }
  } else {
    for (const block of blocks()) {
      if (block.getBoundingClientRect().top > line + 4) break;
      at = Number(block.dataset.at);
    }
  }
  return at;
}
function returnTo(at) {
  if (!at) {
    window.scrollTo(0,0);
    return;
  }
  let top;
  if (active === 'pdf') {
    const index = Math.min(Math.floor(at), pages.length - 1);
    const box = pages[index].box.getBoundingClientRect();
    top = box.top + (at - index) * box.height;
  } else {
    const all = blocks();
    const page = Math.floor(at);
    const nearby = all.filter(b => Math.floor(Number(b.dataset.at)) === page);
    const block = nearby.findLast(b => Number(b.dataset.at) <= at + .002) ||
      nearby[0] || all.findLast(b => Number(b.dataset.at) <= at) || all[0];
    top = block ? block.getBoundingClientRect().top : 0;
  }
  window.scrollBy(0, top - edge());
}

function select(mode) {
  requested = mode;
  readButton.setAttribute('aria-pressed', String(mode==='read'));
  pdfButton.setAttribute('aria-pressed', String(mode==='pdf'));
}
// The current view stays on screen until the other one is ready.
async function display(mode){
  const key=++revision;
  select(mode);
  viewer.setAttribute('aria-busy','true');
  if (!active) {
    viewer.dataset.view=mode;
    status.textContent='Loading CV…';
    status.hidden=false;
  }
  try {
    const pdf=await getPDF();
    if (key!==revision) return;
    if (mode==='read'){
      try {
        reading ??= import('./reader.mjs').then(m=>m.readCV(pdf,article));
        await reading;
      } catch(error) {
        if (key!==revision) return;
        console.warn('CV reading view unavailable:',error);
        readButton.disabled=true;
        readButton.title='This file does not contain readable text.';
        await display('pdf');
        return;
      }
    } else {
      preview ??= preparePages(pdf);
      await preview;
    }
    if (key!==revision) return;
    const at=place();
    active=mode;
    viewer.dataset.view=mode;
    article.hidden=mode!=='read';
    row.hidden=scroller.hidden=mode!=='pdf';
    status.hidden=true;
    metrics();
    resize();
    returnTo(at);
    previousPlace = {mode, at, y:scrollY, width:innerWidth, zoom};
    info();
    viewer.setAttribute('aria-busy','false');
  }catch(error){
    if (key!==revision) return;
    failure(error);
    select(active);
  }
}
function automatic(){
  const want=compact.matches && !readButton.disabled?'read':'pdf';
  if (!manualMode && requested!==want) display(want);
}
for (const button of [readButton,pdfButton]) button.addEventListener('click',()=>{
  if (requested===button.dataset.mode) return;
  manualMode=true;
  display(button.dataset.mode);
});
find('.cv-modes').hidden=false;
compact.addEventListener('change',automatic);
const observer = new ResizeObserver(metrics);
observer.observe(head);
observer.observe(toolbar);
automatic();
