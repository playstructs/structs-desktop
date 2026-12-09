/* Lab composes the existing native tools, retaining their service contracts. */
(function () {
  'use strict';
  var active = null, generation = 0;
  var tabs = [
    { key: 'growth', label: 'Growth · AARRR' },
    { key: 'signing', label: 'Signing diagnostics' },
    { key: 'health', label: 'System health' },
    { key: 'activity', label: 'Order & agent activity' }
  ];
  function unmount(host) {
    generation++;
    if (active && active.host === host) {
      if (active.renderer.unmount) active.renderer.unmount(host);
      active = null;
    }
  }
  function render(host, tab, options) {
    tab = tabs.some(function (t) { return t.key === tab; }) ? tab : 'growth';
    unmount(host);
    var gen = generation;
    var renderer = tab === 'growth' ? window.CommandRoom && window.CommandRoom.galaxy : (window.CommandNative || {})[tab === 'activity' ? 'orders' : 'system'];
    var target = tab === 'growth' ? 'telemetry' : tab;
    host.textContent = '';
    host.className = 'cmd-native lab-workspace';
    var status = document.createElement('p'); status.setAttribute('role', 'status'); status.textContent = 'Reading ' + (tabs.filter(function (t) { return t.key === tab; })[0] || tabs[0]).label + '…'; host.appendChild(status);
    return Promise.resolve().then(function () { return renderer && renderer.ready(); }).then(function (ready) {
      if (gen !== generation) return;
      if (!ready) throw new Error('This tool could not be read.');
      active = { host: host, renderer: renderer };
      return renderer.render(host, target, options || {});
    }).catch(function (error) {
      if (gen !== generation) return;
      host.textContent = '';
      var message = document.createElement('p'); message.setAttribute('role', 'alert'); message.textContent = String(error && error.message || error); host.appendChild(message);
      var retry = document.createElement('button'); retry.type = 'button'; retry.className = 'btn'; retry.textContent = 'Read again'; retry.addEventListener('click', function () { render(host, tab, options); }); host.appendChild(retry);
    });
  }
  (window.CommandNative = window.CommandNative || {}).lab = {
    ready: function () { return Promise.resolve(true); },
    tabs: function () { return tabs.slice(); }, render: render, unmount: unmount
  };
})();
