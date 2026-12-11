// Only the live end of a conversation can stand in for a message alert.
(function () {
  'use strict';
  const bridge = window.__TAURI__?.core;
  if (!bridge || !window.IntersectionObserver) return;

  let view = null, visible = false, frame = 0;
  let sent, sending = false;
  function viewedRoom() {
    if (!view || !visible || !view.scroll.isConnected || document.hidden || !document.hasFocus()
        || document.querySelector('dialog[open]') || (view.recent && view.recent.getAttribute('aria-pressed') !== 'true')) return null;
    const scroll = view.scroll;
    return scroll.clientHeight > 0 && scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 48 ? view.key : null;
  }
  async function publish() {
    const key = viewedRoom();
    if (key) view.onRead?.();
    if (window.__BOARD_WEB__ || sending || sent === key) return;
    sending = true;
    try {
      const [guildId, roomId] = key ? JSON.parse(key) : [null, null];
      await bridge.invoke('matrix_viewed_room', {guildId, roomId});
      sent = key;
    } catch {
      // Allow a later focus, layout or timeline event to retry.
      sent = undefined;
    } finally { sending = false; }
    if (viewedRoom() !== key) publish();
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; publish(); });
  }
  const intersection = new IntersectionObserver(entries => {
    const entry = entries.filter(item => item.target === view?.scroll).pop();
    if (entry) { visible = entry.isIntersecting && entry.intersectionRatio > 0; publish(); }
  });
  const changes = new MutationObserver(schedule);
  const size = new ResizeObserver(schedule);
  window.StructsRefreshViewedRoom = schedule;
  window.StructsViewedRoom = (guildId, roomId, scroll, recent, onRead) => {
    const key = guildId && roomId && scroll ? JSON.stringify([guildId, roomId]) : null;
    const sameRoom = key && key === view?.key;
    intersection.disconnect(); changes.disconnect(); size.disconnect();
    view?.scroll.removeEventListener('scroll', schedule);
    view = null; visible = false;
    if (key) {
      view = { key, scroll, recent, onRead };
      scroll.addEventListener('scroll', schedule, {passive:true});
      intersection.observe(scroll); size.observe(scroll);
      changes.observe(scroll, {childList:true, subtree:true});
      if (recent) changes.observe(recent, {attributes:true, attributeFilter:['aria-pressed']});
    }
    // Legacy chat replaces its transcript on each render. Keep its last reading
    // until the observer measures the replacement for the same room.
    if (!sameRoom) publish();
  };
  window.addEventListener('focus', schedule);
  window.addEventListener('blur', publish);
  window.addEventListener('pagehide', () => window.StructsViewedRoom(null));
  document.addEventListener('visibilitychange', publish);
  document.addEventListener('toggle', schedule, true);
  document.addEventListener('close', schedule, true);
  publish(); // Clear any reading inherited from a previous page in this window.
})();
