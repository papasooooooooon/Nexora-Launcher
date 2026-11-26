// Перевод интерфейса «на лету»: оригиналы написаны по-русски, текст в DOM заменяется по словарю i18n-dict.js.
import DICT from './i18n-dict.js';

export const LANGS = [
  { id: 'ru', name: 'Русский' },
  { id: 'en', name: 'English' },
  { id: 'uk', name: 'Українська' },
  { id: 'pl', name: 'Polski' },
];

const CYR = '[А-Яа-яЁё]';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const IDX = { en: 1, uk: 2, pl: 3 };
const compiled = {};

function compile(lang) {
  if (compiled[lang]) return compiled[lang];
  const i = IDX[lang];
  const map = new Map();
  for (const row of DICT) if (row[i]) map.set(row[0], row[i]);
  const keys = [...map.keys()].sort((a, b) => b.length - a.length);
  // ключи не должны начинаться/заканчиваться внутри слова
  const re = new RegExp(keys.map((k) => `(?<!${CYR})${esc(k)}(?!${CYR})`).join('|'), 'g');
  compiled[lang] = { map, re };
  return compiled[lang];
}

export function translate(text, lang) {
  if (!lang || lang === 'ru' || !/[А-Яа-яЁё]/.test(text)) return text;
  const { map, re } = compile(lang);
  return text.replace(re, (m) => map.get(m) || m);
}

const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
const textOrig = new WeakMap(); // node -> { src, out }
const attrOrig = new WeakMap(); // element -> { attr: { src, out } }
let lang = 'ru';
let observer = null;
let busy = false;

function doText(node) {
  const cur = node.nodeValue;
  let rec = textOrig.get(node);
  if (!rec || cur !== rec.out) rec = { src: cur, out: cur }; // React обновил текст: новый оригинал
  const out = translate(rec.src, lang);
  rec.out = out;
  textOrig.set(node, rec);
  if (node.nodeValue !== out) node.nodeValue = out;
}
function doEl(el) {
  let recs = attrOrig.get(el);
  for (const a of ATTRS) {
    if (!el.hasAttribute(a)) continue;
    const cur = el.getAttribute(a);
    if (!recs) { recs = {}; attrOrig.set(el, recs); }
    let r = recs[a];
    if (!r || cur !== r.out) r = { src: cur, out: cur };
    r.out = translate(r.src, lang);
    recs[a] = r;
    if (cur !== r.out) el.setAttribute(a, r.out);
  }
}
function walk(root) {
  if (root.nodeType === 3) { doText(root); return; }
  if (root.nodeType !== 1) return;
  if (root.tagName === 'SCRIPT' || root.tagName === 'STYLE' || root.tagName === 'TEXTAREA') return;
  doEl(root);
  for (let n = root.firstChild; n; n = n.nextSibling) walk(n);
}

export function setLanguage(l) {
  lang = IDX[l] || l === 'ru' ? l : 'ru';
  document.documentElement.lang = lang;
  if (typeof document === 'undefined') return;
  busy = true;
  try { walk(document.body); } finally { busy = false; }
  if (!observer) {
    observer = new MutationObserver((list) => {
      if (busy || lang === 'ru') return;
      busy = true;
      try {
        for (const m of list) {
          if (m.type === 'characterData') doText(m.target);
          else if (m.type === 'attributes') doEl(m.target);
          else m.addedNodes.forEach(walk);
        }
      } finally { busy = false; }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
}
