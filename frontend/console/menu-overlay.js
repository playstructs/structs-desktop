/* Structs Desktop — the menu, alone, in the borderless window over the game.
 *
 * menu.html draws one panel and nothing else; the ground around it is clear.
 * A pick opens the Console at its route and puts this window away. Escape and
 * losing focus put it away too. This window reads and opens windows; it signs
 * nothing (Rust refuses it: `is_untrusted_label`).
 *
 *   window.MenuOverlay.show()   // the desktop app calls this each time ⌘K shows the window again
 */
(function () {
  'use strict';
  const K = window.Kit, M = window.ConsoleMenu;
  const invoke = (command, args) => {
    const core = window.__TAURI__ && window.__TAURI__.core;
    return core ? core.invoke(command, args || {}) : Promise.reject(new Error('Desktop connection unavailable.'));
  };
  const away = () => invoke('mcp_palette_overlay', { open: false }).catch(() => { /* already away */ });
  let menu = null, note = null;

  function build() {
    const root = document.getElementById('sx-root');
    const panel = K.el('div', 'sui-panel sui-theme-player sx-menu-panel'), chunk = K.el('div', 'sui-panel-chunk sui-mod-grow sui-mod-shrink');
    const screen = K.el('div', 'sui-screen sui-screen-full-width'), body = K.el('div', 'sui-page-body-screen sx-body'), fit = K.el('div', 'sx-fit');
    screen.style.flexGrow = '1'; screen.style.minHeight = '0';
    body.append(fit); screen.append(body); chunk.append(screen);
    panel.append(K.el('div', 'sui-panel-edge-left'), chunk, K.el('div', 'sui-panel-edge-right'));
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Menu');
    root.append(panel);
    note = K.col();
    menu = M.mount(fit, {
      close() { /* the pick decides: the window goes once the Console has opened */ },
      async go(route) {
        note.replaceChildren();
        try { await invoke('open_console_window', { route }); away(); }
        catch (e) { note.replaceChildren(K.failed(e)); menu.focus(); }
      },
      /* Enter with nothing typed: the Console, where it was left. */
      async home() {
        note.replaceChildren();
        try { await invoke('open_console_window', {}); away(); }
        catch (e) { note.replaceChildren(K.failed(e)); menu.focus(); }
      },
    });
    fit.append(note);
  }

  /* WKWebView does not deliver keydown Escape to a focused field here; keyup arrives. */
  let escAt = 0;
  function onEscape(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (Date.now() - escAt < 300) return;
    escAt = Date.now();
    away();
  }
  window.addEventListener('keydown', onEscape, true);
  window.addEventListener('keyup', onEscape, true);
  window.addEventListener('blur', away);
  /* ⌘K again puts it away, as it does in the game window. */
  window.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && !e.altKey && String(e.key).toLowerCase() === 'k') { e.preventDefault(); away(); } }, true);

  window.MenuOverlay = {
    show() { if (!menu) return; if (note) note.replaceChildren(); menu.reset(); },
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
