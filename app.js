import { BUTTONS, build, dropped, openDisc, openUpdate, Problem } from './game.js';
import { TEXT } from './i18n.js';

const $ = (id) => document.getElementById(id);
const gb = (n) => (n / 1e9).toFixed(1);
let lang = 'en';
let disc = null, update = null, busy = false, stopping = false;
const states = {};  // element id -> [message key, values, kind], to redraw on a language change

const fill = (key, values = {}) =>
  TEXT[lang][key].replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');

function say(id, key, values, kind = '') {
  states[id] = [key, values, kind];
  $(id).textContent = key ? fill(key, values) : '';
  $(id).className = 'state ' + kind;
}

function translate() {
  document.documentElement.lang = lang;
  for (const node of document.querySelectorAll('[data-t]')) node.textContent = TEXT[lang][node.dataset.t];
  for (const node of document.querySelectorAll('[data-lang]')) node.classList.toggle('on', node.dataset.lang === lang);
  for (const [id, state] of Object.entries(states)) say(id, ...state);
}

const fail = (id, error) => say(id, error instanceof Problem ? error.code : 'failed',
  { d: error instanceof Problem ? error.detail : error.message }, 'bad');

const ready = () => { $('build').disabled = busy || !disc || !update || !window.showDirectoryPicker; };

const picked = (input) => [...input.files].map((f) => ({ path: f.webkitRelativePath || f.name, blob: f }));

let request = 0;  // only the last choice counts

async function chooseDisc(list) {
  if (busy) return;
  const mine = ++request;
  disc = null;
  ready();
  say('discState', 'checking');
  try {
    const files = await openDisc(await list);
    if (mine !== request) return;
    disc = files;
    say('discState', 'discOk', { n: disc.length, gb: gb(disc.reduce((n, f) => n + f.size, 0)) }, 'good');
  } catch (error) {
    if (mine !== request) return;
    fail('discState', error);
  }
  ready();
}

for (const id of ['iso', 'folder']) {
  $(id).addEventListener('change', (event) => {
    if (event.target.files.length) chooseDisc(picked(event.target));
  });
}

// A file dropped beside the box must not make the browser open it and leave the page.
for (const type of ['dragover', 'drop']) window.addEventListener(type, (event) => event.preventDefault());

function dropZone(zone, choose) {
  zone.addEventListener('dragover', () => zone.classList.add('over'));
  zone.addEventListener('dragleave', (event) => {
    if (!zone.contains(event.relatedTarget)) zone.classList.remove('over');
  });
  zone.addEventListener('drop', (event) => {
    zone.classList.remove('over');
    // Both lists are only readable while the event is being handled.
    const entries = [...event.dataTransfer.items].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
    const files = [...event.dataTransfer.files].map((f) => ({ path: f.name, blob: f }));
    if (entries.length || files.length) choose(entries.length ? dropped(entries) : files);
  });
}
dropZone($('discDrop'), chooseDisc);
dropZone($('updateDrop'), chooseUpdate);

let updateRequest = 0;

async function chooseUpdate(list) {
  if (busy) return;
  const mine = ++updateRequest;
  update = null;
  ready();
  say('updateState', 'checking');
  try {
    const files = await openUpdate(await list);
    if (mine !== updateRequest) return;
    update = files;
    say('updateState', 'updateOk', {}, 'good');
  } catch (error) {
    if (mine !== updateRequest) return;
    fail('updateState', error);
  }
  ready();
}

$('update').addEventListener('change', (event) => {
  if (event.target.files.length) chooseUpdate(picked(event.target));
});

// Read before anything is written, so a page missing one fails early.
function buttonDrawings() {
  return Promise.all(BUTTONS.map(async (name) => {
    const answer = await fetch(`tasti/${name}`);
    if (!answer.ok) throw new Error(`tasti/${name}: ${answer.status}`);
    return { name, data: new Uint8Array(await answer.arrayBuffer()) };
  }));
}

async function write(root) {
  busy = true;
  stopping = false;
  ready();
  $('stop').hidden = $('progress').hidden = false;
  try {
    const buttons = await buttonDrawings();
    const result = await build(root, [...disc, ...update], buttons, (done, total, file) => {
      $('progress').value = done / total;
      say('buildState', 'writing', { file, gb: gb(done), total: gb(total) });
    }, () => stopping);
    say('buildState', result.kept ? 'doneKept' : 'done', { n: result.files, k: result.kept }, 'good');
    if (result.hasArgs) $('buildState').textContent += TEXT[lang].argsFound;
  } catch (error) {
    fail('buildState', error);
  }
  busy = false;
  $('stop').hidden = true;
  ready();
}

$('build').addEventListener('click', async () => {
  let root;
  try {
    root = await window.showDirectoryPicker({ mode: 'readwrite' });
  } catch {
    return;  // closed without choosing
  }
  await write(root);
});
$('stop').addEventListener('click', () => { stopping = true; });
window.addEventListener('beforeunload', (event) => { if (busy) event.preventDefault(); });
for (const node of document.querySelectorAll('[data-lang]')) {
  node.addEventListener('click', () => { lang = node.dataset.lang; translate(); });
}
$('unsupported').hidden = !!window.showDirectoryPicker;
translate();
