/* Lab composes the existing native tools, retaining their service contracts. */
(function () {
  'use strict';
  var active = null, generation = 0;
  var tabs = [
    { key: 'growth', label: 'Growth · AARRR' },
    { key: 'signing', label: 'Signing diagnostics' },
    { key: 'health', label: 'System health' },
    { key: 'network', label: 'Network' },
    { key: 'activity', label: 'Order & agent activity' }
  ];
  function node(tag, text, cls) {
    var n = document.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n;
  }
  function metric(value) { return value == null ? 'Unavailable' : typeof value === 'number' ? value.toLocaleString() : String(value); }
  var network = {
    ready: function () { return Promise.resolve(true); },
    render: function (host) {
      var gen = generation;
      return window.__TAURI__.core.invoke('mcp_health', {}).then(function (data) {
        if (gen !== generation) return;
        host.textContent = '';
        var head = host.appendChild(node('div', null, 'lab-network-head'));
        head.appendChild(node('h1', 'Network'));
        var refresh = head.appendChild(node('button', 'Refresh', 'btn')); refresh.type = 'button';
        refresh.addEventListener('click', function () { render(host, 'network'); });
        head.appendChild(node('p', 'Read at ' + new Date().toLocaleTimeString() + ' · Counts are local to this app session.', 'hint'));
        var body = host.appendChild(node('div', null, 'lab-network-grid'));
        [['Guild API', 'guild_api_requests'], ['Chain LCD', 'lcd_requests']].forEach(function (entry) {
          var stats = data[entry[1]] || {};
          var section = body.appendChild(node('section'));
          section.appendChild(node('h2', entry[0]));
          var list = section.appendChild(node('dl', null, 'lab-network-metrics'));
          [['Current minute so far', stats.this_minute], ['Previous minute', stats.last_minute], ['Since launch', stats.total]].forEach(function (pair) {
            list.appendChild(node('dt', pair[0])); list.appendChild(node('dd', metric(pair[1])));
          });
          section.appendChild(node('h3', 'Busiest paths'));
          section.appendChild(node('p', 'Recent recorded minute bucket; up to eight paths. This may differ from the current minute.', 'hint'));
          var table = section.appendChild(node('table', null, 'tbl'));
          table.setAttribute('aria-label', entry[0] + ' busiest paths');
          var tr = table.appendChild(node('thead')).appendChild(node('tr'));
          ['Path', 'Requests'].forEach(function (name) { var th = tr.appendChild(node('th', name)); th.scope = 'col'; });
          var rows = table.appendChild(node('tbody'));
          (stats.top_paths || []).forEach(function (path) {
            var row = rows.appendChild(node('tr')); row.appendChild(node('td', path.path)); row.appendChild(node('td', metric(path.count)));
          });
          if (!stats.top_paths || !stats.top_paths.length) section.appendChild(node('p', stats.top_paths ? 'No paths recorded in this bucket.' : 'Path counts unavailable.', 'hint'));
        });
        var verify = data.verify || {};
        var section = host.appendChild(node('section', null, 'lab-network-verify'));
        section.appendChild(node('h2', 'Verification reads'));
        var list = section.appendChild(node('dl', null, 'lab-network-metrics'));
        [['Configured source', verify.source], ['Snapshot hits', verify.snapshot_hits], ['Guild reads', verify.guild_reads], ['LCD reads', verify.lcd_reads], ['Fallbacks to LCD', verify.failovers_to_lcd], ['Dropped telemetry records', data.telemetry_dropped]].forEach(function (pair) {
          list.appendChild(node('dt', pair[0])); list.appendChild(node('dd', metric(pair[1])));
        });
      });
    }
  };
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
    var renderer = tab === 'network' ? network : tab === 'growth' ? window.CommandRoom && window.CommandRoom.galaxy : (window.CommandNative || {})[tab === 'activity' ? 'orders' : 'system'];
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
