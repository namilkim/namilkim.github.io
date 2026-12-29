// Reflow a text-based, single-column CV from the very same PDF as the viewer.
// Geometry is in PDF text units. No page numbers, font IDs or CV entries are fixed.
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const period = /^(?:19|20)\d{2}(?:\s*[-–—]\s*(?:\d{2,4}|present|current|now))?(?:\s*\([^()]+\))?$/i;
const label = /^([\p{L}][\p{L} &-]{0,28}:)\s+/u;
const node = (tag, cls = '', text = '') => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
};
// Where a block starts in the PDF: page index plus the fraction of that page above it.
// cv.mjs uses it to keep the reader's place when the view changes.
const mark = (el, line) => {
  el.dataset.at = line.at.toFixed(4);
  return el;
};

// Characters can be split into separate runs, including the @ in an email.
// Use the gap between runs to distinguish word spaces from font changes.
function makeLine(line) {
  const parts = line.parts.sort((a,b) => a.x - b.x);
  let last, text = '';
  for (const part of parts) {
    part.gap = last ? part.x - last.end : 0;
    if (last && (part.gap > line.size * .14 || /\s$/.test(last.raw) || /^\s/.test(part.raw))) text += ' ';
    part.start = text.length;
    text += part.raw.trim();
    last = part;
  }
  // A right-aligned year or date range shares a baseline with its institution.
  const stamp = parts.find(p => p.gap > line.size && period.test(text.slice(p.start)));
  return {...line, text, x: parts[0].x, right: last.end, dateAt: stamp?.start};
}

async function pageLines(page) {
  const content = await page.getTextContent();
  const runs = [];
  for (const item of content.items) {
    if (!item.str?.trim()) continue;
    const [a,b,,,x,y] = item.transform;
    if (Math.abs(b) > Math.abs(a)) throw new Error('CV has rotated text');
    runs.push({x, y, end:x+item.width, size:item.height || Math.abs(a),
      font:item.fontName, raw:item.str.normalize('NFC').replace(/\s+/g, ' ')});
  }
  if (!runs.length) throw new Error('CV has a page with no text layer');
  const lines = [];
  const [,bottom,,top] = page.view;
  // The year column and body sometimes differ by a small fraction of an em.
  for (const run of runs.sort((a,b) => b.y - a.y)) {
    let line = lines.at(-1);
    if (!line || line.y - run.y > .32 * line.size) {
      const above = (top - run.y - run.size) / (top - bottom);
      line = {y:run.y, size:run.size, parts:[], page:page.pageNumber,
        at:page.pageNumber - 1 + Math.min(.999, Math.max(0, above))};
      lines.push(line);
    }
    line.parts.push(run);
  }
  return lines.map(makeLine);
}

function skipMargins(pages) {
  if (pages.length < 2) return pages.flat();
  // Only suppress repeated, isolated margin lines. Keep every body paragraph.
  const repeated = new Set();
  for (const pos of [0,-1]) {
    const edges = pages.map(lines => lines.at(pos));
    const first = edges[0];
    if (edges.every((row,i) => row.text === first.text && Math.abs(row.y-first.y) < first.size &&
        Math.abs(row.y - pages[i].at(pos === 0 ? 1 : -2)?.y) > 1.8 * first.size)) {
      edges.slice(pos === 0 ? 1 : 0).forEach(row => repeated.add(row));
    }
  }
  return pages.flatMap(lines => lines.filter((line,i) =>
    !repeated.has(line) && !((i === 0 || i === lines.length - 1) &&
      /^(?:page\s*)?\d{1,3}(?:\s*(?:\/|of)\s*\d+)?$/i.test(line.text))));
}

function appendLinked(parent,text) {
  const pattern = /https?:\/\/[^\s<>|]+|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\+\d[\d ()-]{6,}\d/gi;
  let start = 0;
  for (const m of text.matchAll(pattern)) {
    const value = m[0].replace(/[.,;]+$/, '');
    parent.append(text.slice(start,m.index));
    const link = node('a', '', value);
    if (/^https?:\/\//i.test(value)) {
      link.href = value;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    } else if (value.startsWith('+') && !value.includes('@')) {
      link.href = 'tel:+' + value.replace(/\D/g,'');
    } else link.href = 'mailto:' + value;
    parent.append(link);
    start = m.index + value.length;
  }
  parent.append(text.slice(start));
}

function intro(lines) {
  const head = mark(node('div', 'reader-intro'), lines[0]);
  head.append(node('h2', '', lines[0].text));
  for (const row of lines.slice(1)) {
    const contact = row.text.includes('|');
    const p = node('p', contact ? 'reader-contact' : '');
    for (const part of row.text.split(/\s*\|\s*/)) {
      if (p.childNodes.length) p.append(' ');
      appendLinked(p,part.replace(/(\d-)\s+(?=\d)/g, '$1'));
    }
    head.append(p);
  }
  return head;
}

const join = rows => rows.map(row => row.text).join(' ').replace(/\u00ad /g, '');
function body(rows) {
  const p = node('p');
  const text = join(rows);
  // A publication's journal often uses a distinct italic font after the date.
  const tail = rows.at(-1).parts.at(-1).font;
  const boundary = rows.flatMap(r => r.parts).findLast(part => part.font !== tail);
  if (boundary) {
    const line = rows.findIndex(r => r.parts.includes(boundary));
    const offset = join(rows.slice(0,line)).length + (line ? 1 : 0) + boundary.start + boundary.raw.trim().length;
    if (text.slice(0,offset).endsWith(')') && /^\s*\p{L}/u.test(text.slice(offset))) {
      appendLinked(p,text.slice(0,offset));
      p.append(' ',node('em','',text.slice(offset).trim()));
      return p;
    }
  }
  appendLinked(p,text);
  return p;
}

function renderEntry({rows,notes}) {
  const article = mark(node('article','reader-entry'), rows[0]);
  const i = rows.findIndex(r => r.dateAt !== undefined);
  if (i < 0) article.append(body(rows));
  else {
    const row = rows[i];
    const pair = node('div','reader-pair');
    if (i) article.append(node('h3','',join(rows.slice(0,i))));
    const school = row.text.slice(0,row.dateAt).trim();
    const dates = row.text.slice(row.dateAt).replace(/\s*[-–—]\s*/, '–').replace(/(\d)\(/,'$1 (');
    const years = node('time','reader-year',dates);
    years.dateTime = dates.slice(0,4);
    pair.append(i ? node('p','reader-meta',school) : node('h3','',school), years);
    article.append(pair);
    if (rows.length > i+1) article.append(body(rows.slice(i+1)));
  }
  for (const note of notes) {
    const p = node('p','reader-note');
    const text = join(note);
    const match = text.match(label);
    if (match) p.append(node('strong','',match[1]),' ');
    appendLinked(p,text.slice(match?.[0].length || 0));
    article.append(p);
  }
  return article;
}

function groupEntries(rows, size, bodyWidth) {
  const entries = [];
  const left = Math.min(...rows.map(r => r.x));
  const shortList = rows.every(r => r.dateAt === undefined && r.right-left < bodyWidth * .6);
  let prev;
  for (const row of rows) {
    let entry = entries.at(-1);
    const note = entry && row.x-left > size && row.dateAt === undefined &&
      (row.size < .98 * size || label.test(row.text));
    const gap = prev && (prev.page !== row.page || prev.y-row.y > 1.48 * size);
    if (note) {
      if (gap || !entry.notes.length || label.test(row.text)) entry.notes.push([]);
      entry.notes.at(-1).push(row);
    } else {
      if (!entry || gap || shortList || entry.notes.length ||
          (row.dateAt !== undefined && entry.rows.some(r => r.dateAt !== undefined))) {
        entry = {rows:[],notes:[]};
        entries.push(entry);
      }
      entry.rows.push(row);
    }
    prev = row;
  }
  return entries;
}

export async function readCV(pdf, container) {
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) pages.push(await pageLines(await pdf.getPage(n)));
  const lines = skipMargins(pages);
  if (!lines.length || lines.some(line => line.text.includes('\uFFFD'))) throw new Error('Unreadable CV text');
  const size = median(lines.map(r => r.size));
  const width = Math.max(...lines.map(r => r.right-r.x));
  const fragment = document.createDocumentFragment();
  const sections = [];
  let prev;
  for (const line of lines) {
    const separated = !prev || line.page !== prev.page || prev.y - line.y > 1.6 * size;
    const caps = /\p{Lu}{2}/u.test(line.text) && !/\p{Ll}/u.test(line.text);
    const heading = line.dateAt === undefined && separated && line.text.length < 80 &&
      ((caps && line.size >= size * .98) || line.size > 1.18 * size);
    if (heading && (prev || line.size < 1.3 * size)) {
      const title = caps ? line.text.replace(/[A-Z]{4,}/g, word => word[0] + word.slice(1).toLowerCase()) : line.text;
      sections.push({title,line,rows:[]});
    } else {
      if (!sections.length) sections.push({rows:[]});
      sections.at(-1).rows.push(line);
    }
    prev = line;
  }
  if (!sections[0].title && lines[0].size > 1.15 * size) {
    const first = sections[0].rows;
    fragment.append(intro(first.splice(0, sections.length > 1 && first.length <= 6 ? first.length : 1)));
  }
  for (const {title,line,rows} of sections) {
    if (!title && !rows.length) continue;
    const section = node('section','reader-section');
    if (title) section.append(mark(node('h2','',title), line));
    for (const entry of groupEntries(rows,size,width)) section.append(renderEntry(entry));
    fragment.append(section);
  }
  container.replaceChildren(fragment);
}
