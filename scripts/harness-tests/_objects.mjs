// What the object-page suites share (sx-objects, sx-objects-member, sx-objects-more).
import { boot, calls, settle, go } from './_sx.mjs';

export const extra = ['frontend/console/dossier.js', 'frontend/console/objects.js', 'frontend/console/needs.js'];
export const start = (hash = '#lab/history', fix) => boot({ hash, rooms: ['war', 'sim', 'intel'], fixtures: ['shared', 'intel', 'objects'], extra, fix });
export const txt = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
export const $ = (w, sel) => w.document.querySelector(sel);
export const page = w => $(w, '#workspace .sx-obj');
export const trail = w => txt($(w, '#workspace .sx-trail'));
export const tabs = w => [...w.document.querySelectorAll('#workspace .sx-objtabs a[data-tab]')];
export const tab = (w, name) => tabs(w).find(a => a.dataset.tab === name) || null;
export const acts = w => [...w.document.querySelectorAll('#workspace .sx-dossier-acts .sui-screen-btn')];
export const act = (w, label) => acts(w).find(b => b.textContent.trim() === label || b.textContent.trim().startsWith(label + ' · ')) || null;
export const floats = w => [...w.document.querySelectorAll('.sx-float')];
export const tk = w => floats(w).at(-1) || null;
export const lit = w => txt($(w, '.sui-screen-nav-items .sui-mod-active'));
export const press = async (w, node, ms = 120) => { if (!node) throw Error('nothing to press'); node.click(); await settle(w, ms); };
export const pressIn = async (w, root, label, ms = 160) => { const a = [...root.querySelectorAll('a, button')].find(x => x.textContent.trim() === label); if (!a) throw Error('no ' + label + ' in: ' + txt(root)); a.click(); await settle(w, ms); };
export const last = (w, cmd) => calls(w, cmd).at(-1);
export const open = async (w, hash, ms = 260) => { await go(w, hash); await settle(w, ms); return page(w); };
export const list = (w, name) => $(w, '#workspace .pg-list[data-list="' + name + '"]');
export const figs = w => [...w.document.querySelectorAll('#workspace .pg-fig')].map(f => txt(f)).join(' | ');
export const typeIn = async (w, root, label, value, ms = 400) => { const f = [...root.querySelectorAll('input')].find(i => i.getAttribute('aria-label') === label) || root.querySelector('input'); f.value = value; f.dispatchEvent(new w.Event('input')); f.dispatchEvent(new w.Event('change')); await settle(w, ms); };
