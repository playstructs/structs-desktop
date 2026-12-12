// ⌘K over the game: the menu alone in its own borderless window.
//
//   node scripts/harness-tests/palette.test.mjs
//
// Three parts, the way the feature is built:
//   the page      frontend/console/menu.html — the menu and nothing else
//   the host      the ⌘K block in frontend/structs-config.js (the game window)
//   the window    src-tauri/src/mcp/command_windows.rs — what it loads and may do
import { JSDOM } from './node_modules/jsdom/lib/api.js';
import { existsSync } from 'node:fs';
import { overlay, read, settle, check, done } from './_menu.mjs';

// ══ The page ═════════════════════════════════════════════════════════════════
{
  const m = await overlay();
  const { w, d } = m;
  check('the page loads the menu and its two foundations, nothing of the rooms', m.scripts.join(' ') === 'frontend/console/services.js frontend/console/kit.js frontend/console/menu.js frontend/console/menu-overlay.js', m.scripts.join(' '));
  check('…and only SUI and the kit for style', [...m.page.matchAll(/href="([^"]+)"/g)].map(x => x[1]).join(' ') === '../css/normalize.css ../css/structicons.css ../css/sui/sui.css kit.css');
  check('one panel is drawn, a dialog named Menu, with no rail and no room', d.querySelectorAll('.sui-panel').length === 1 && d.querySelector('.sui-panel').getAttribute('role') === 'dialog'
    && d.querySelector('.sui-panel').getAttribute('aria-label') === 'Menu' && !d.getElementById('sx-rail') && !d.getElementById('workspace'));
  check('the ground around it is clear', /html\.sx-menu-only, html\.sx-menu-only body \{ background: transparent; \}/.test(read('frontend/console/kit.css')) && d.documentElement.classList.contains('sx-menu-only'));
  check('the field has the keyboard', d.activeElement === m.field() && /^Menu: /.test(m.field().getAttribute('aria-label')));
  check('it opens on next, pinned, the rooms, messages and maps', m.groups().join(' ') === 'NEEDS YOU PINNED OPEN MESSAGES MAPS', m.groups().join(' '));
  check('each need is its own row, where the Console would open a panel', m.names().slice(0, 2).join(' | ') === 'Raid on Oymop Major | North Ring is dark');
  check('it reads; it asks for nothing that signs', [...new Set(w.__CALLS__.map(c => c.command))].sort().join(' ') === 'get_guild_configs matrix_unread mcp_needs_you mcp_planet_names mcp_raids mcp_roster', [...new Set(w.__CALLS__.map(c => c.command))].join(' '));
  check('…and the roster is read as held, with no sweep started', JSON.stringify(m.calls('mcp_roster')[0].args) === '{}');
  check('nothing is listening for app events', Object.keys(w.__LISTENERS__).length === 0);

  // A pick: the Console at the route, then the window goes away.
  m.reset();
  await m.type('ener'); await m.key({ key: 'Enter' });
  const order = w.__CALLS__.map(c => c.command);
  check('a pick opens the Console at its route', JSON.stringify(m.calls('open_console_window')[0].args) === '{"route":"energy"}', JSON.stringify(m.calls('open_console_window')));
  check('…and then puts the window away, in that order', order.indexOf('open_console_window') >= 0 && order.indexOf('mcp_palette_overlay') > order.indexOf('open_console_window')
    && JSON.stringify(m.calls('mcp_palette_overlay')[0].args) === '{"open":false}', order.join(' '));

  // A pick the app refuses stays on screen.
  w.__FIX__.open_console_window = () => { throw new Error('Unknown Console destination'); };
  m.reset();
  await m.type('2-223'); await m.key({ key: 'Enter' });
  check('a refused pick stays, in the app\'s own words', m.calls('mcp_palette_overlay').length === 0 && /UNKNOWN CONSOLE DESTINATION/i.test(d.querySelector('.sui-panel').textContent), d.querySelector('.sui-panel').textContent.slice(-120));
  check('…and the field keeps the keyboard', d.activeElement === m.field());
  w.__FIX__.open_console_window = { ok: true };

  // Ways out.
  m.reset();
  await m.key({ key: 'Escape' }, 'keyup');
  check('Escape on keyup closes it (the keydown never arrives in this WKWebView)', m.calls('mcp_palette_overlay').length === 1 && m.calls('mcp_palette_overlay')[0].args.open === false);
  await settle(w, 320); m.reset();
  await m.key({ key: 'Escape' }); await m.key({ key: 'Escape' }, 'keyup');
  check('a keydown and its keyup close it once', m.calls('mcp_palette_overlay').length === 1, String(m.calls('mcp_palette_overlay').length));
  await m.key({ key: 'a' }, 'keyup');
  check('any other key leaves it', m.calls('mcp_palette_overlay').length === 1);
  m.reset(); w.dispatchEvent(new w.Event('blur')); await settle(w);
  check('losing focus closes it', m.calls('mcp_palette_overlay').length === 1);
  m.reset(); await m.key({ key: 'k', metaKey: true });
  check('⌘K again closes it', m.calls('mcp_palette_overlay').length === 1 && m.calls('open_console_window').length === 0);

  // Shown again by the app: Rust evals SHOW_SCRIPT.
  const rs = read('src-tauri/src/mcp/command_windows.rs');
  const show = /const SHOW_SCRIPT: &str = "((?:[^"\\]|\\.)*)";/.exec(rs);
  check('command_windows.rs still has the script that shows the menu again', !!show);
  await m.type('asher');
  check('(a name was typed and people were found)', m.names().some(n => /Asher/.test(n)));
  m.reset();
  w.eval(show[1].replace(/\\"/g, '"'));
  await settle(w, 80);
  check('shown again it is empty, at the top, with fresh readings', m.field().value === '' && d.activeElement === m.field() && m.groups()[0] === 'NEEDS YOU' && m.calls('mcp_needs_you').length === 1 && !m.names().some(n => /Asher/.test(n)));

  // Strangers' names are text.
  await m.type('xx');
  check('a name is drawn as text, never as markup', !d.querySelector('.sx-menu-row img') && m.names().some(n => n.includes('<img src=x')));
  for (const f of ['frontend/console/menu.js', 'frontend/console/menu-overlay.js']) {
    check(f + ' builds no markup from strings', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(read(f)));
  }
}

// ══ The host: the game window's ⌘K ═══════════════════════════════════════════
{
  const src = read('frontend/structs-config.js');
  const start = src.indexOf('/* ── [structs-universe] ⌘K over the game');
  const end = src.indexOf('// ── P4-P · HUD strip over the game');
  check('the host block is in structs-config.js, which is what the game window loads', start > 0 && end > start && /<script src="structs-config\.js">/.test(read('frontend/index.html')));
  const block = src.slice(start, end);
  const code = block.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  check('the block declares its own bridge — this file has no file-wide TAURI', /var TAURI = window\.__TAURI__;/.test(code) && code.indexOf('TAURI') === code.indexOf('var TAURI = window.__TAURI__;') + 'var '.length);
  check('nothing of the menu is drawn in the game document: no frame, no host node, no bridge', !/iframe|createElement|postMessage|FRAME_CMDS|board\.html/.test(code));
  check('the old palette frame is gone from the whole file', !/structs-palette-host|view=palette/.test(src));

  const boot = (invoke) => {
    const dom = new JSDOM('<!doctype html><body><div id=game>the game</div></body>', { runScripts: 'outside-only', url: 'https://tauri.localhost/' });
    const w = dom.window, calls = [];
    w.__TAURI__ = { core: { invoke: (cmd, args) => { calls.push({ cmd, args }); return invoke ? invoke(cmd, args) : Promise.resolve({ open: true }); } } };
    w.eval(block);
    const key = init => { const e = new w.KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init)); w.document.body.dispatchEvent(e); return e; };
    return { w, calls, key };
  };
  {
    const g = boot();
    const cues = []; g.w.StructsSound = { cue: ids => cues.push(ids[0]) };
    check('nothing is asked for until the key is pressed', g.calls.length === 0 && g.w.document.body.children.length === 1);
    const e = g.key({ key: 'k', metaKey: true });
    await settle(g.w);
    check('⌘K asks the app to show the menu window', g.calls.length === 1 && g.calls[0].cmd === 'mcp_palette_overlay' && g.calls[0].args.open === true, JSON.stringify(g.calls));
    check('…and the game never sees the key', e.defaultPrevented);
    check('…and still nothing is added to the game document', g.w.document.body.children.length === 1);
    check('showing it makes the open sound', cues.join(' ') === 'ui.palette.open');
    g.w.dispatchEvent(new g.w.Event('focus')); g.w.dispatchEvent(new g.w.Event('focus'));
    check('the keyboard coming back to the game makes the close sound, once', cues.join(' ') === 'ui.palette.open ui.palette.close');
    g.key({ key: 'K', ctrlKey: true }); await settle(g.w);
    check('Ctrl-K is the same key on the other platform', g.calls.length === 2);
    const alt = g.key({ key: 'k', metaKey: true, altKey: true }); g.key({ key: 'j', metaKey: true }); g.key({ key: 'k' }); await settle(g.w);
    check('a modifier we do not claim, and every other key, is left to the game', g.calls.length === 2 && !alt.defaultPrevented);
    // The keycap in the strip presses the same key.
    g.w.dispatchEvent(new g.w.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true })); await settle(g.w);
    check('the keycap\'s synthetic key on window opens it too', g.calls.length === 3);
  }
  {
    const g = boot(cmd => (cmd === 'mcp_palette_overlay' ? Promise.reject(new Error('window unavailable')) : Promise.resolve({})));
    g.key({ key: 'k', metaKey: true }); await settle(g.w);
    check('if the menu window cannot be shown, the key opens the Console, where the same menu is', g.calls.map(c => c.cmd).join(' ') === 'mcp_palette_overlay open_console_window', g.calls.map(c => c.cmd).join(' '));
  }
  {
    let release; const g = boot(() => new Promise(r => { release = r; }));
    g.key({ key: 'k', metaKey: true }); g.key({ key: 'k', metaKey: true }); await settle(g.w);
    check('a second press while the first is being answered asks once', g.calls.length === 1);
    release({ open: true }); await settle(g.w);
    g.key({ key: 'k', metaKey: true }); await settle(g.w);
    check('…and the key works again after', g.calls.length === 2);
  }
}

// ══ The window: what Rust loads and what it may do ═══════════════════════════
{
  const rs = read('src-tauri/src/mcp/command_windows.rs'), gate = read('src-tauri/src/mcp/tools/board_pages.rs'), web = read('src-tauri/src/mcp/web_board.rs');
  check('the window loads the menu page', /pub const OVERLAY_PAGE: &str = "console\/menu\.html";/.test(rs) && /WebviewUrl::App\(OVERLAY_PAGE\.into\(\)\)/.test(rs) && existsSync(new URL('../../frontend/console/menu.html', import.meta.url)));
  check('…borderless, clear, over the game, hidden when it loses focus', ['.decorations(false)', '.transparent(true)', '.always_on_top(true)', 'WindowEvent::Focused(false)'].every(s => rs.includes(s)));
  const untrusted = /pub\(crate\) fn is_untrusted_label\(label: &str\) -> bool \{([\s\S]*?)\n\}/.exec(gate);
  check('the menu window is not a trusted label: it cannot sign or change settings', !!untrusted && untrusted[1].includes('command_windows::PALETTE_LABEL'));
  const family = /pub fn is_board_window\(label: &str\) -> bool \{([\s\S]*?)\n\}/.exec(web);
  check('…and it is not in the board family (no struct acts, no board events)', !!family && !family[1].includes('PALETTE_LABEL'));
  check('the old palette view is gone', !existsSync(new URL('../../frontend/board.html', import.meta.url)) || !/view=palette/.test(rs));
  check('no page of the app frames a palette any more', !/view=palette/.test(rs + read('frontend/structs-config.js')));
}
done();
