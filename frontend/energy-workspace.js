/* Energy overview: observed native data and existing action entrypoints.
 * The historical charts, allocation controls and market stay in Power.
 */
(function (root) {
  'use strict';
  var doc = root.document;
  function el(tag, cls, text) {
    var node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  }
  function number(value) {
    return value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
  }
  function power(value) {
    var n = number(value);
    if (n == null) return 'Unavailable';
    return root.Power.fmt.pw(n / 1e6);
  }
  function button(host, text, action, primary) {
    var b = host.appendChild(el('button', 'btn' + (primary ? ' pri' : ''), text));
    b.type = 'button'; b.addEventListener('click', action); return b;
  }
  function go(tab) { root.Command.go('power', tab); }
  function record(kind, id) { if (id) root.Command.openDossier(kind, String(id)); }
  function render(host, model, options, refresh) {
    host.classList.add('energy-overview');
    var raw = model.raw || {};
    var header = host.appendChild(el('header', 'workspace-heading'));
    var title = header.appendChild(el('div'));
    title.appendChild(el('h1', '', 'Energy'));
    title.appendChild(el('p', 'hint', 'Account power · ' + (raw.player_name || model.player || 'Identity unavailable')));
    button(header, 'Market', function () { go('market'); });
    var columns = host.appendChild(el('div', 'workspace-columns'));
    var main = columns.appendChild(el('div', 'workspace-primary'));
    var aside = columns.appendChild(el('aside', 'workspace-aside'));
    var issue = (model.needs || []).find(function (row) { return row.plan && /^(feed|infuse)$/.test(row.plan.act); });
    if (issue) {
      var warning = main.appendChild(el('section', 'workspace-warning'));
      warning.appendChild(el('h2', '', issue.title || 'Power needs attention'));
      warning.appendChild(el('p', '', issue.reason || issue.words || issue.label || 'Inspect the current source and member demand.'));
      button(warning, 'Inspect distribution', function () { go('power'); }, true);
    }
    var lifecycle = main.appendChild(el('section', 'energy-lifecycle'));
    lifecycle.appendChild(el('h2', '', 'Energy lifecycle'));
    var steps = lifecycle.appendChild(el('ol', 'energy-steps'));
    [['Extract', 'Ore', 'alpha-ore'], ['Refine', 'Alpha', 'alpha-matter'], ['Infuse', 'Capacity', 'energy'], ['Distribute', 'Power', 'energy']].forEach(function (step) {
      var item = steps.appendChild(el('li'));
      var icon = item.appendChild(el('img', 'energy-stage-icon'));
      icon.src = 'img/sui/icon/icon-' + step[2] + '.png'; icon.alt = ''; icon.width = 24; icon.height = 24;
      item.appendChild(el('small', 'hint', step[0])); item.appendChild(el('strong', '', step[1]));
    });
    var actions = lifecycle.appendChild(el('div', 'btns'));
    button(actions, 'Mining & refining', function () { go('harvest'); });
    var infuse = button(actions, 'Review infusion', function () { root.Power.infuse(model, options); });
    infuse.disabled = !model.player || !model.reactor || !model.reactor.id;
    if (infuse.disabled) infuse.title = 'A player and reactor observation are required.';
    button(actions, 'Distribution', function () { go('power'); }, true);
    var observations = main.appendChild(el('section', 'energy-account'));
    observations.appendChild(el('h2', '', 'Account observation'));
    var values = observations.appendChild(el('dl', 'energy-values'));
    [['Own generation', raw.own_mw], ['Received share', raw.shared_mw], ['Rented capacity', raw.rented_mw], ['Total supply', raw.supply_mw], ['Draw', raw.draw_mw], ['Allocated out', raw.load_mw]].forEach(function (pair) {
      var group = values.appendChild(el('div')); group.appendChild(el('dt', 'hint', pair[0])); group.appendChild(el('dd', '', power(pair[1])));
    });
    var stations = main.appendChild(el('section', 'energy-stations'));
    stations.appendChild(el('h2', '', 'Stations & distribution'));
    var scope = root.StructsScope && root.StructsScope.get ? root.StructsScope.get() : 'armada';
    var word = root.StructsScope && root.StructsScope.word ? root.StructsScope.word() : 'Armada';
    stations.appendChild(el('p', 'hint', 'Connections in scope · ' + word));
    var result = stations.appendChild(el('div', 'energy-table-wrap'));
    result.setAttribute('role', 'region'); result.setAttribute('aria-label', 'Station distribution'); result.tabIndex = 0;
    var status = result.appendChild(el('p', 'hint', 'Reading station observations…')); status.setAttribute('role', 'status');
    function loadStations() {
      return root.Command.route('viz_wall', { scope: scope, group_by: 'substation' }).then(function (data) {
        if (!host.isConnected) return;
        result.textContent = '';
        if (!data || !Array.isArray(data.substations)) throw new Error('Station observations unavailable');
        if (!data.substations.length) { result.appendChild(el('p', 'hint', 'No station observations in this scope.')); return; }
        var table = result.appendChild(el('table', 'workspace-table'));
        var head = table.appendChild(el('thead')).appendChild(el('tr'));
        ['Station', 'Raw supply', 'Connections', 'Member share', ''].forEach(function (label) { var th = head.appendChild(el('th', '', label)); th.scope = 'col'; });
        var body = table.appendChild(el('tbody'));
        data.substations.forEach(function (station) {
          var row = body.appendChild(el('tr'));
          var identity = row.appendChild(el('td', '', station.name || station.id || 'Unknown station'));
          if (station.name && station.id) identity.appendChild(el('small', 'hint', station.id));
          row.appendChild(el('td', '', power(station.capacity_mw)));
          row.appendChild(el('td', '', number(station.connections) == null ? 'Unavailable' : String(station.connections)));
          row.appendChild(el('td', '', power(station.share_mw)));
          var inspect = button(row.appendChild(el('td')), 'Inspect', function () { record('substation', station.id); });
          inspect.disabled = !station.id; inspect.setAttribute('aria-label', 'Inspect station ' + (station.name || station.id || 'unavailable'));
        });
      }).catch(function () {
        if (!host.isConnected) return;
        result.textContent = '';
        var failure = result.appendChild(el('p', 'hint', 'Station observations unavailable.')); failure.setAttribute('role', 'status');
        button(result, 'Retry station read', loadStations);
      });
    }
    loadStations();
    aside.appendChild(el('h2', '', 'Inspect & coordinate'));
    if (model.substation && model.substation.id) button(aside, 'Inspect connected station', function () { record('substation', model.substation.id); });
    if (model.guild && model.guild.id) button(aside, 'Inspect guild', function () { record('guild', model.guild.id); });
    button(aside, 'Orders', function () { root.Command.go('orders'); });
    var commsStatus = aside.appendChild(el('p', 'hint')); commsStatus.setAttribute('role', 'status');
    button(aside, 'Open Comms', function () {
      commsStatus.textContent = '';
      root.Command.route('open_chat_window', {}).catch(function () { commsStatus.textContent = 'Comms could not open. Try again.'; });
    });
    aside.appendChild(el('h2', '', 'Power observations'));
    aside.appendChild(el('p', 'hint', 'Raw station supply and delivered member share are separate observations.'));
    button(aside, 'Refresh observations', refresh);
    button(aside, 'Flow history', function () { go('flow'); });
  }
  root.EnergyWorkspace = { render: render };
})(window);
