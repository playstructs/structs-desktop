/* Lab composes the existing native tools, retaining their service contracts. */
(function () {
  'use strict';
  var active = null, generation = 0;
  var tabs = [
    { key: 'growth', label: 'Growth · AARRR' },
    { key: 'signing', label: 'Signing diagnostics' },
    { key: 'health', label: 'System health' },
    { key: 'network', label: 'Network' },
    { key: 'lookup', label: 'Data lookup' },
    { key: 'activity', label: 'Order & agent activity' }
  ];
  function node(tag, text, cls) {
    var n = document.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n;
  }
  function metric(value) { return value == null ? 'Unavailable' : typeof value === 'number' ? value.toLocaleString() : String(value); }
  var networkTimer = null, networkPending = null, networkCadence = 0;
  function scheduleNetwork(host, gen) {
    clearTimeout(networkTimer);
    if (!networkCadence || gen !== generation) return;
    networkTimer = setTimeout(function () {
      if (gen !== generation || !host.isConnected) return;
      if (document.hidden) { scheduleNetwork(host, gen); return; }
      network.render(host);
    }, networkCadence);
  }
  var network = {
    unmount: function () { clearTimeout(networkTimer); networkPending = null; },
    ready: function () { return Promise.resolve(true); },
    render: function (host) {
      var gen = generation;
      if (networkPending && networkPending.gen === gen) return networkPending.promise;
      clearTimeout(networkTimer);
      var priorRefresh = host.querySelector('[data-network-control=refresh]');
      if (priorRefresh) { priorRefresh.disabled = true; priorRefresh.textContent = 'Reading…'; }
      var promise = window.__TAURI__.core.invoke('mcp_health', {}).then(function (data) {
        if (gen !== generation) return;
        var focused = host.contains(document.activeElement) && document.activeElement.getAttribute('data-network-control');
        host.textContent = '';
        var head = host.appendChild(node('div', null, 'lab-network-head'));
        head.appendChild(node('h1', 'Network'));
        var refresh = head.appendChild(node('button', 'Refresh', 'btn')); refresh.type = 'button';
        refresh.setAttribute('data-network-control', 'refresh');
        refresh.addEventListener('click', function () { network.render(host); });
        var label = head.appendChild(node('label', 'Refresh rate', 'lab-network-cadence'));
        var cadence = label.appendChild(node('select'));
        cadence.setAttribute('data-network-control', 'cadence');
        [['Manual', 0], ['Every 15 seconds', 15000], ['Every minute', 60000]].forEach(function (entry) {
          var option = cadence.appendChild(node('option', entry[0])); option.value = entry[1];
        });
        cadence.value = String(networkCadence);
        cadence.addEventListener('change', function () { networkCadence = Number(cadence.value); scheduleNetwork(host, gen); });
        if (focused === 'refresh') refresh.focus();
        if (focused === 'cadence') cadence.focus();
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
      }).catch(function (error) {
        if (gen !== generation) return;
        if (!host.querySelector('.lab-network-head')) throw error;
        var notice = host.querySelector('.lab-network-stale');
        if (!notice) {
          notice = node('p', null, 'lab-network-stale'); notice.setAttribute('role', 'status');
          host.querySelector('.lab-network-head').appendChild(notice);
        }
        notice.textContent = 'Refresh failed. Showing the last successful reading. Refresh to try again.';
      }).finally(function () {
        if (gen !== generation) return;
        networkPending = null;
        var button = host.querySelector('[data-network-control=refresh]');
        if (button) { button.disabled = false; button.textContent = 'Refresh'; }
        if (host.querySelector('.lab-network-head')) scheduleNetwork(host, gen);
      });
      networkPending = { gen: gen, promise: promise };
      return promise;
    }
  };
  var lookupText = '', lookupSource = 'reference', lookupOrigin = null, lookupRunOnce = false;
  var lookupKinds = { 0:'guild', 1:'player', 2:'planet', 4:'substation', 5:'struct', 9:'fleet', 10:'provider' };
  var lookup = {
    ready: function () { return Promise.resolve(true); },
    render: function (host) {
      host.textContent = '';
      var gen = generation, request = 0;
      var section = host.appendChild(node('section', null, 'lab-lookup'));
      section.appendChild(node('h1', 'Data lookup'));
      section.appendChild(node('p', 'Read up to eight exact IDs: guilds, players, planets, substations, Structs, fleets or providers.', 'hint'));
      if(lookupOrigin) {
        var context=section.appendChild(node('div',null,'lab-lookup-origin'));
        context.appendChild(node('p','From activity record ' + lookupOrigin.id + (lookupOrigin.block == null?'':' · recorded block ' + lookupOrigin.block) + '. Lookup reads current state, not state at the event.'));
        var back=context.appendChild(node('button','Back to activity','btn'));back.type='button';back.addEventListener('click',function(){window.Command.go('lab','activity');});
      }
      var form = section.appendChild(node('form', null, 'lab-lookup-form'));
      var label = form.appendChild(node('label', 'Object IDs'));
      var input = label.appendChild(node('input')); input.type = 'text'; input.value = lookupText;
      input.placeholder = '1-195, 2-8812'; input.autocomplete = 'off'; input.spellcheck = false;
      input.addEventListener('input', function () { lookupText = input.value; lookupOrigin=null; var origin=section.querySelector('.lab-lookup-origin');if(origin)origin.remove(); });
      var sourceLabel = form.appendChild(node('label', 'Source'));
      var source = sourceLabel.appendChild(node('select')); source.className = 'lab-lookup-source';
      [['reference','Reference summary'],['chain','Raw chain record']].forEach(function(v){var option=source.appendChild(node('option',v[1]));option.value=v[0];});
      source.value=lookupSource; source.addEventListener('change',function(){lookupSource=source.value;});
      var submit = form.appendChild(node('button', 'Look up', 'btn')); submit.type = 'submit';
      var status = section.appendChild(node('p')); status.setAttribute('role', 'status');
      var results = section.appendChild(node('div', null, 'lab-lookup-results'));
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        if(submit.disabled) return;
        var ids = Array.from(new Set(input.value.trim().split(/[\s,]+/).filter(Boolean)));
        if (!ids.length || ids.length > 8 || ids.some(function (id) { return !/^(0|1|2|4|5|9|10)-[0-9]+$/.test(id); })) {
          status.textContent = 'Enter one to eight supported object IDs, separated by spaces or commas.'; return;
        }
        var current = ++request;
        submit.disabled = true; status.textContent = 'Reading ' + ids.length + ' object' + (ids.length === 1 ? '' : 's') + '…';
        results.textContent = '';
        var readingSource=source.value;
        window.__TAURI__.core.invoke(readingSource==='chain'?'mcp_object_records':'matrix_refs', { ids:ids }).then(function (data) {
          if (gen !== generation || current !== request) return;
          if(readingSource==='chain') {
            if(!data || !Array.isArray(data.records)) throw new Error('Raw records unavailable');
            status.textContent='Raw chain records · read at ' + new Date().toLocaleTimeString() + '. Each record may be served at a different block; this is not a synchronized snapshot.';
            ids.forEach(function(id){
              var record=data.records.find(function(r){return r && r.id===id;});
              var row=results.appendChild(node('section',null,'lab-lookup-result'));
              row.appendChild(node('h2',id));
              if(!record){row.appendChild(node('p','No chain response returned for this ID.'));return;}
              row.appendChild(node('p','Configured chain LCD · ' + record.path,'hint'));
              if(record.error){row.appendChild(node('p','Read failed: ' + record.error));return;}
              if(!Object.prototype.hasOwnProperty.call(record,'record')){row.appendChild(node('p','No chain record returned.'));return;}
              row.appendChild(node('p','Block: ' + (record.height == null?'Not reported':record.height)));
              var raw=row.appendChild(node('details'));raw.open=true;raw.appendChild(node('summary','Raw chain JSON'));
              var json=JSON.stringify(record.record,null,2);var pre=raw.appendChild(node('pre',json));pre.tabIndex=0;pre.setAttribute('aria-label','Raw chain record for ' + id);
              var copy=row.appendChild(node('button','Copy JSON','btn'));copy.type='button';
              var feedback=row.appendChild(node('p'));feedback.setAttribute('role','status');
              row.insertBefore(copy,raw);row.insertBefore(feedback,raw);
              copy.addEventListener('click',function(){
                if(copy.disabled)return;copy.disabled=true;feedback.textContent='Copying…';
                Promise.resolve().then(function(){if(!navigator.clipboard || !navigator.clipboard.writeText)throw new Error('Clipboard unavailable');return navigator.clipboard.writeText(json);})
                  .then(function(){feedback.textContent='JSON copied';},function(){feedback.textContent='Could not copy. Select the JSON above to copy it manually.';})
                  .finally(function(){copy.disabled=false;});
              });
            });
            return;
          }
          if(!data || !Array.isArray(data.refs)) throw new Error('Reference data unavailable');
          var refs = data.refs;
          status.textContent = 'Read at ' + new Date().toLocaleTimeString() + '. Reference data may be cached for up to two minutes; it is not a full chain record.';
          ids.forEach(function (id) {
            var ref = refs.find(function (r) { return r && r.id === id; });
            var row = results.appendChild(node('section', null, 'lab-lookup-result'));
            row.appendChild(node('h2', ref && ref.title ? ref.title + ' · ' + id : id));
            if (!ref) { row.appendChild(node('p', 'No reference returned. The object may be unavailable or unsupported.')); return; }
            var facts = row.appendChild(node('dl', null, 'lab-network-metrics'));
            (Array.isArray(ref.rows) ? ref.rows : []).forEach(function (fact) {
              facts.appendChild(node('dt', fact.label)); facts.appendChild(node('dd', metric(fact.value)));
            });
            var open = row.appendChild(node('button', 'Open dossier', 'btn')); open.type = 'button';
            open.addEventListener('click', function () { window.Command.openDossier(lookupKinds[id.split('-')[0]], id); });
            var raw = row.appendChild(node('details')); raw.appendChild(node('summary', 'Source fields · matrix_refs'));
            raw.appendChild(node('pre', JSON.stringify(ref, null, 2)));
          });
        }).catch(function () {
          if (gen === generation && current === request) status.textContent = 'Lookup failed. Your IDs are kept; try Look up again.';
        }).finally(function () { if (gen === generation && current === request) submit.disabled = false; });
      });
      if(lookupRunOnce){lookupRunOnce=false;form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));}
    }
  };
  window.LabLookup = {
    open: function(id, origin) {
      if(!/^(0|1|2|4|5|9|10)-[0-9]+$/.test(String(id))) return false;
      lookupText=String(id);lookupSource='chain';lookupOrigin=origin ? {id:String(origin.id),block:origin.block} : null;lookupRunOnce=true;
      window.Command.go('lab','lookup');
      return true;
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
    var renderer = tab === 'lookup' ? lookup : tab === 'network' ? network : tab === 'growth' ? window.CommandRoom && window.CommandRoom.galaxy : (window.CommandNative || {})[tab === 'activity' ? 'orders' : 'system'];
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
