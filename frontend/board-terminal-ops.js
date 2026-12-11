// STRUCTS TERMINAL — the operations cards.
//
// The same data Team Ops shows, one concern per card, drawn for a column
// instead of a page: hashing (the proof queue, solve rates, the tasks),
// signing (the queue, the results), power (guild grid, reactor fuel,
// allocations), the fleet roster, raids, war (posture, targets, grudges,
// vetoes, incidents), a wallet and the system's health. Every card reads the
// command the page reads and acts through the command the page acts
// through — nothing here is a second copy of a page.
//
// Loaded after board-terminal.js; registers into Board.Terminal.
(function () {
  'use strict';
  var Board = window.Board, T = Board.Terminal, H = Board.helpers;
  var invoke = function (cmd, args) { return Board.T.core.invoke(cmd, args || {}); };
  var add = function (type, params, w) { return T.add(type, params, w); };
  var PC = function () { return window.StructsPlayerCard; };
  var tiles = function (list) {
    var strip = H.el('div', 'hstrip tm-tiles');
    list.forEach(function (t) { strip.appendChild(H.statTile(t[0], t[1], t[2] || null, t[3] || null)); });
    return strip;
  };
  var cap = function (host, text) { var c = H.el('div', 'tm-cap'); c.appendChild(H.el('span', 'fstat-l', text)); host.appendChild(c); return c; };
  var pct = function (v) { var n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v)); return isNaN(n) ? 0 : n; };
  var doorRow = function (items) {
    var row = H.el('div', 'tm-doors-row');
    items.forEach(function (it) {
      var a = H.el('a', 'sui-screen-btn ' + (it.primary ? 'sui-mod-primary' : 'sui-mod-secondary'), it.label);
      a.href = 'javascript:void(0)';
      a.addEventListener('click', function () { it.onClick(a); });
      row.appendChild(a);
    });
    return row;
  };
  // ── Tickets ───────────────────────────────────────────────────────────
  // A card that shows something you can change should offer the change. A
  // ticket is the shape that makes that safe: a few fields, a PREVIEW that
  // says what the chain will do, and a confirm before anything is signed.
  // The guild bank card was the first; this is that pattern, shared.
  //
  // spec: { fields:[{key,label,kind:'choice'|'amount'|'text',options,placeholder,value,hint}],
  //         cta, danger, preview(values)->Promise|null, facts(preview)->[[label,value,tone]],
  //         confirm(values,preview)->{title,rows,cta}, submit(values)->Promise, done(),
  //         doneText }   (field `inputmode` overrides the numeric keypad)
  var readControl = function (n) { return T.readControl(n); };
  function ticket(spec) {
    var box = H.el('div', 'tm-ticket');
    var inputs = {}, timer = null, last = null;
    var out = H.el('div', 'tm-ticket-note');
    var go = H.el('a', 'sui-screen-btn ' + (spec.danger ? 'sui-mod-destructive' : 'sui-mod-primary'), spec.cta || 'Sign');
    go.href = 'javascript:void(0)';

    function values() {
      var v = {};
      Object.keys(inputs).forEach(function (k) { v[k] = readControl(inputs[k]); });
      return v;
    }
    /* `seed` is what the fields held BEFORE the rebuild.
     *
     * A field function that depends on another field — the free SLOTS of the
     * chosen ambit, say — was asked for its shape after `inputs` had already
     * been cleared, so it read an empty form and offered the first ambit's
     * slots whichever ambit you picked. */
    function paintFields(seed) {
      var fields = H.el('div', 'tm-ticket-fields');
      // A ticket with nothing to fill in is a real shape — "Return home" has
      // one answer — so no `fields` means no fields, not a crash.
      (typeof spec.fields === 'function' ? spec.fields(seed || values()) : (spec.fields || [])).forEach(function (f) {
        var ctl;
        if (f.kind === 'choice') ctl = H.selectBox(String(f.value == null ? (f.options[0] || {}).value : f.value), f.options, function () { changed(true); });
        else {
          ctl = H.textBox(f.value == null ? '' : String(f.value), f.placeholder || '', function () { changed(false); });
          ctl.setAttribute('inputmode', f.inputmode || 'numeric');
          ctl.addEventListener('input', function () { changed(false); });
        }
        inputs[f.key] = ctl;
        var wrap = H.field(f.label, ctl);
        if (f.hint) wrap.title = f.hint;
        fields.appendChild(wrap);
      });
      var old = box.querySelector('.tm-ticket-fields');
      // First paint: the note and the button are not in the box yet.
      if (old) box.replaceChild(fields, old);
      else if (out.parentNode === box) box.insertBefore(fields, out);
      else box.appendChild(fields);
    }
    function changed(rebuild) {
      if (rebuild && typeof spec.fields === 'function') { var keep = values(); inputs = {}; paintFields(keep); restore(keep); }
      if (timer) clearTimeout(timer);
      timer = setTimeout(runPreview, 250);
    }
    function restore(keep) {
      Object.keys(keep).forEach(function (k) {
        var ctl = inputs[k]; if (!ctl || !keep[k]) return;
        var inner = ctl.value != null && ctl.tagName !== 'DIV' ? ctl : ctl.querySelector && ctl.querySelector('select, input');
        if (inner && inner.tagName === 'INPUT') inner.value = keep[k];
      });
    }
    function runPreview() {
      last = null;
      out.innerHTML = '';
      if (!spec.preview) return;
      var p = spec.preview(values());
      if (!p) return;
      out.appendChild(H.stateBlock('loading', 'checking…'));
      p.then(function (res) {
        out.innerHTML = '';
        (res && res.warnings || []).forEach(function (w) { out.appendChild(H.stateBlock('warning', String(w))); });
        if (res && res.ok === false) { out.appendChild(H.stateBlock('error', String(res.refusal || 'refused'))); return; }
        last = res;
        var facts = spec.facts ? spec.facts(res) : [];
        if (facts.length) out.appendChild(tiles(facts));
      }).catch(function (e) { out.innerHTML = ''; out.appendChild(H.stateBlock('error', String(e))); });
    }
    go.addEventListener('click', function () {
      var v = values();
      var c = spec.confirm ? spec.confirm(v, last) : null;
      var run = function () {
        go.classList.add('is-busy');
        spec.submit(v).then(function () {
          go.classList.remove('is-busy');
          out.innerHTML = ''; out.appendChild(H.stateBlock('info', spec.doneText || 'queued for signing'));
          if (spec.done) spec.done();
        }).catch(function (e) {
          go.classList.remove('is-busy');
          out.innerHTML = ''; out.appendChild(H.stateBlock('error', String(e)));
        });
      };
      if (!c) { run(); return; }
      var body = H.el('div');
      (c.rows || []).forEach(function (r) { body.appendChild(H.fact ? H.fact(r[0], r[1]) : H.row(r[0], r[1])); });
      H.confirmModal(c.title, body, c.cta || spec.cta || 'Confirm', run);
    });

    paintFields();
    box.appendChild(out);
    box.appendChild(go);
    runPreview();
    return box;
  }

  var human = function (s) { return String(s || '?').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase(); };
  var fail = function (host, what, e) { host.innerHTML = ''; host.appendChild(H.stateBlock('error', what + ' unavailable: ' + e)); };

  // ── Hashing (mcp_work) ───────────────────────────────────────────────────
  var TASK_ICON = { MINE: 'icon-mine', REFINE: 'icon-refine', BUILD: 'icon-in-progress', RAID: 'icon-raid' };
  // ── CREW ──────────────────────────────────────────────────────────────
  //
  // A crew is other people's machines finishing your proofs, and yours
  // finishing theirs. Two cards because there are two questions and they are
  // asked at different times: WHO is in it and what is open to whom (this
  // card), and what that costs (the next one).
  //
  // The grant is the part that reads alarming and is not: the chain's
  // `PermHash*` bits gate exactly four completion messages and nothing else,
  // so opening your work hands over no tokens, no structs and no account. The
  // row says which of the four roads the permission came down — owner, a
  // direct grant, or a guild rank — because they expire differently and a
  // single "allowed" could not explain tomorrow's failure.
  /* These chips are about SIGNING rights only. Anybody may compute a proof
   * for anybody — the grinding input is public — so "Closed" here never
   * means "cannot help"; it means "cannot finish it without you". */
  var AUTH_CHIP = {
    owner: ['Yours', 'ok'], granted: ['Granted', 'ok'],
    guild_rank: ['By rank', 'ok'], denied: ['Closed', 'muted'],
  };
  function authChip(label, v) {
    var a = AUTH_CHIP[String(v || 'denied')] || ['Unknown', 'muted'];
    return H.statTile(label, a[0], null, v == null ? 'muted' : a[1]);
  }

  /* Which cards have their friend picker open. A refresh replaces the
   * card's body, and a picker replaced mid-search was the bug that first
   * froze this card's cadence at zero; now the card keeps refreshing and
   * simply leaves a body alone while somebody is typing in it. */
  var PICKER_OPEN = {};
  /* Which folds are open, per card. The card is quiet by default — one
   * status line, one state, doors — and everything else is a row you open.
   * A refresh must not close what you opened. */
  var FOLDS_OPEN = {};

  T.register('crew', {
    label: 'Cluster',
    describe: function () { return 'Cluster'; },
    cadenceMs: 20000,
    render: function (host, p, ctx) {
      if (PICKER_OPEN[ctx.id] && !ctx.first) return Promise.resolve();
      return invoke('crew_links').then(function (d) {
        var links = (d && d.links) || [];
        var bus = d.bus || {};
        var pherals = d.pherals || [];
        var rates = d.rates || [];
        var feed = d.feed || [];
        var lp = d.last_pass;
        host.innerHTML = '';
        var open = FOLDS_OPEN[ctx.id] || (FOLDS_OPEN[ctx.id] = {});
        function refresh() { PICKER_OPEN[ctx.id] = false; T.refresh(ctx.id, true); }
        function lbl(text, mod) { return H.el('span', 'fstat-l' + (mod ? ' is-' + mod : ''), text); }
        function sep() { return lbl('·', 'sep'); }

        /* ── One status line ──────────────────────────────────────────
         * Everything a glance needs, as words, plus one square per
         * peripheral: amber for a pheral heard from this session, teal
         * for a proxy you have granted. */
        var status = H.el('div', 'tm-status');
        status.appendChild(lbl(d.helping ? 'in sync' : 'me', d.helping ? 'live' : null));
        status.appendChild(sep());
        status.appendChild(lbl(plural(pherals.length, 'pheral')));
        if (bus.ceiling) {
          status.appendChild(sep());
          status.appendChild(lbl(H.fmtInt(bus.signed_this_hour || 0) + ' spent this hour'));
        }
        if (bus.node_lag != null) {
          status.appendChild(sep());
          status.appendChild(lbl(bus.node_stalled ? 'node ' + H.fmtInt(bus.node_lag) + ' behind' : 'node ok', bus.node_stalled ? 'bad' : null));
        }
        var dots = H.el('div', 'tm-dots');
        pherals.slice(0, 12).forEach(function () { dots.appendChild(H.el('div', 'tm-dot is-pheral')); });
        links.filter(function (l) { return l.kind !== 'anyone' && (l.they_can_help_me === 'granted' || l.open_to_guild); })
          .slice(0, 6).forEach(function () { dots.appendChild(H.el('div', 'tm-dot is-proxy')); });
        if (dots.childNodes.length) status.appendChild(dots);
        host.appendChild(status);

        /* ── Trouble is never folded ───────────────────────────────── */
        if (bus.node_stalled) {
          host.appendChild(H.stateBlock('error',
            'node ' + H.fmtInt(bus.node_lag || 0) + ' blocks behind the chain — holding proofs until it catches up'));
        }
        if (bus.refused_ceiling) {
          host.appendChild(H.stateBlock('warning',
            H.fmtInt(bus.refused_ceiling) + ' refused at the ceiling · CONFIG › cluster (sign)'));
        }
        if (lp && d.helping && !(d.taking || 0) && links.length) {
          if (!lp.ripe) {
            host.appendChild(H.stateBlock('info', 'Nothing ripe across ' + H.fmtInt(lp.members || 0) + ' in the cluster.'));
          } else if (!lp.started) {
            host.appendChild(H.stateBlock('warning', H.fmtInt(lp.ripe) + ' ready · ' + H.fmtInt(lp.declined || 0) + ' left alone'));
          }
        }

        /* ── The state, large, with whom ───────────────────────────── */
        var hero = H.el('div', 'tm-hero');
        hero.appendChild(H.el('div', 'tm-hero-v' + (d.helping ? '' : ' is-me'), d.helping ? 'in sync' : 'me'));
        var with_ = [];
        var guildLink = links.filter(function (l) { return l.kind === 'guild'; })[0];
        var friends = links.filter(function (l) { return l.kind === 'player'; });
        if (guildLink) with_.push(guildLink.name && guildLink.name !== 'My guild' ? guildLink.name : 'your guild');
        if (friends.length) with_.push(friends.length === 1 ? (friends[0].name || friends[0].subject) : plural(friends.length, 'friend'));
        hero.appendChild(H.el('div', 'fstat-l tm-hero-l',
          d.helping && with_.length ? 'you are · with ' + with_.join(' and ')
            : d.helping ? 'you are' : 'you are · on your own'));
        host.appendChild(hero);

        /* ── Doors ─────────────────────────────────────────────────────
         * "Contribute" opens the two answers — my guild, a friend — in
         * place. For a newcomer they are open already: the question is
         * the card. "Pay pherals" is the bounty card's door. */
        var doors = H.el('div', 'tm-doors-row');
        var pickBox = H.el('div');
        pickBox.hidden = !!links.length && !open.contribute;
        doors.appendChild(armed({
          label: links.length ? 'Contribute more' : 'Contribute',
          toggle: function () { open.contribute = pickBox.hidden; pickBox.hidden = !pickBox.hidden; },
        }));
        var pay = H.el('a', 'sui-screen-btn sui-mod-default');
        pay.href = 'javascript:void(0)';
        pay.appendChild(H.el('span', null, 'Send to pherals'));
        pay.addEventListener('click', function () { T.add('crewpay', { room: 'helpers' }); });
        doors.appendChild(pay);
        host.appendChild(doors);

        var pick = H.el('div', 'tm-doors-row');
        pick.style.justifyContent = 'center';
        pick.appendChild(armed({
          label: 'My guild',
          confirm: d.guild_id ? 'Contribute to ' + d.guild_id + '?' : 'You are not in a guild',
          enabled: !!d.guild_id,
          run: function () { return invoke('crew_help_guild', { openMyWork: false }); },
          after: refresh,
        }));
        var friendBox = H.el('div');
        pick.appendChild(armed({
          label: 'A friend',
          toggle: function () {
            friendBox.hidden = !friendBox.hidden;
            PICKER_OPEN[ctx.id] = !friendBox.hidden;
            if (!friendBox.hidden) friendPicker(friendBox, ctx, refresh);
          },
        }));
        friendBox.hidden = true;
        pickBox.appendChild(pick);
        pickBox.appendChild(friendBox);
        host.appendChild(pickBox);

        /* ── Folds ─────────────────────────────────────────────────────
         * Each is one row with a count; open, it shows the section it
         * names. Nothing is drawn for a section with nothing in it. */
        var folds = H.el('div', 'tm-folds');
        function fold(key, label, build) {
          var row = H.el('div', 'tm-fold');
          row.setAttribute('data-fold', key);
          row.appendChild(H.el('span', 'fstat-l', label));
          row.appendChild(H.el('span', 'fstat-l tm-fold-caret', open[key] ? '▾' : '▸'));
          row.addEventListener('click', function () { open[key] = !open[key]; T.refresh(ctx.id, true); });
          folds.appendChild(row);
          if (open[key]) {
            var body = H.el('div', 'tm-fold-body');
            build(body);
            folds.appendChild(body);
          }
        }

        if (links.length) fold('sync', 'Synchronized · ' + H.fmtInt(links.length), function (body) {
          links.forEach(function (l) {
            var guild = l.kind === 'guild';
            if (l.kind === 'anyone') {
              var ad = H.el('div', 'tm-doors-row');
              var setRate = H.el('a', 'sui-screen-btn sui-mod-primary');
              setRate.href = 'javascript:void(0)';
              setRate.appendChild(H.el('span', null, l.pay_enabled && l.rate ? 'Terms' : 'Set a rate'));
              setRate.addEventListener('click', function () { T.add('crewpay', { room: l.crew_id }); });
              ad.appendChild(setRate);
              ad.appendChild(armed({ label: 'Stop', destructive: true, confirm: 'Stop paying pherals?',
                run: function () { return invoke('crew_stop', { crewId: l.crew_id }); }, after: refresh }));
              body.appendChild(H.resultRow({
                icon: 'icon-send-alpha', title: 'Any pheral',
                subtitle: l.pay_enabled && l.rate ? amt(l.rate, l.denom || 'ualpha') + ' per difficulty' : 'not paying',
                chips: [H.statTile('paying', l.pay_enabled ? 'on' : 'off', null, l.pay_enabled ? 'live' : 'muted')],
                action: ad,
              }));
              return;
            }
            var chips = guild
              ? [H.statTile('my proxies', l.open_to_guild ? 'rank ≤ ' + l.open_to_guild : 'none', null, l.open_to_guild ? 'ok' : 'muted')]
              : [authChip('my proxy', l.they_can_help_me), authChip('their proxy', l.i_can_help_them)];
            var opened = guild ? !!l.open_to_guild : l.they_can_help_me === 'granted';
            var row = H.el('div', 'tm-doors-row');
            row.appendChild(armed({
              label: opened ? 'Revoke proxy' : 'Make them my proxy',
              destructive: opened,
              confirm: opened
                ? (guild ? 'Revoke the guild as your proxy?' : 'Revoke ' + (l.name || l.subject) + ' as your proxy?')
                : (guild ? 'Make anyone in ' + l.subject + ' your proxy?' : 'Make ' + (l.name || l.subject) + ' your proxy?'),
              run: function () {
                if (guild) return invoke(opened ? 'crew_close_guild' : 'crew_open_guild', { guildId: l.subject, roomId: l.crew_id });
                return invoke(opened ? 'crew_revoke' : 'crew_grant', { helperPlayerId: l.subject, roomId: l.crew_id });
              },
              after: refresh,
            }));
            row.appendChild(armed({ label: 'Stop', destructive: true, confirm: 'Stop contributing, and leave?',
              run: function () { return invoke('crew_stop', { crewId: l.crew_id }); }, after: refresh }));
            var pc = PC();
            body.appendChild(H.resultRow({
              portrait: guild || !pc ? null : pc.portrait(null),
              icon: guild ? 'icon-guild' : (pc ? null : 'icon-member'),
              title: String(l.name || l.subject),
              subtitle: guild ? 'your whole guild' : String(l.subject),
              chips: chips,
              action: row,
            }));
          });
        });

        if (pherals.length) fold('pherals', 'Pherals · ' + H.fmtInt(pherals.length), function (body) {
          var pt = H.resultTable(); pt.classList.add('list-short');
          pherals.slice(0, 8).forEach(function (r) {
            var pc = PC();
            pt.appendChild(H.resultRow({
              portrait: pc ? pc.portrait(null) : null, icon: pc ? null : 'icon-member',
              title: String(r.name || r.player),
              subtitle: H.fmtInt(r.spent || 0) + ' spent of ' + H.fmtInt(r.sent || 0) + ' sent' + (r.last_ms ? ' · ' + H.ago(r.last_ms) + ' ago' : ''),
            }));
          });
          body.appendChild(pt);
        });

        if (rates.length) fold('rates', 'Paying in the cluster · ' + H.fmtInt(rates.length), function (body) {
          var rt = H.resultTable(); rt.classList.add('list-short');
          rates.slice(0, 5).forEach(function (r) {
            rt.appendChild(H.resultRow({
              icon: 'icon-send-alpha', title: String(r.name || r.payer),
              subtitle: amt(r.rate, r.denom || 'ualpha') + ' per difficulty'
                + (r.per_helper_cap ? ' · up to ' + amt(r.per_helper_cap, r.denom || 'ualpha') + ' each' : '')
                + (r.min_payout ? ' · paid from ' + amt(r.min_payout, r.denom || 'ualpha') : ''),
            }));
          });
          body.appendChild(rt);
        });

        if (feed.length) fold('recent', 'Recent · ' + H.fmtInt(feed.length), function (body) {
          var FEED_ICON = { posted: 'icon-outgoing', finished: 'icon-success', accepted: 'icon-success', refused: 'icon-blocked', credit: 'icon-send-alpha' };
          var ft = H.resultTable(); ft.classList.add('list-short');
          feed.slice(0, 6).forEach(function (f) {
            ft.appendChild(H.resultRow({ icon: FEED_ICON[f.kind] || 'icon-info', title: String(f.text || ''),
              subtitle: f.at_ms ? H.ago(f.at_ms) + ' ago' : '' }));
          });
          body.appendChild(ft);
        });

        if (d.crew_threshold != null) fold('thresholds',
          'Thresholds · cluster ≤ ' + H.fmtInt(d.crew_threshold) + (d.own_threshold != null ? ' · mine ≤ ' + H.fmtInt(d.own_threshold) : ''),
          function (body) {
            var th = H.el('div', 'tm-doors-row');
            th.appendChild(H.field('Cluster work at difficulty ≤',
              H.stepper(Number(d.crew_threshold) || 1, { min: 1, max: 64, step: 1, width: '3.5em' }, function (nv) {
                invoke('crew_threshold_set', { threshold: Number(nv) }).then(refresh)
                  .catch(function (e) { Board.stamp && Board.stamp('Cluster: ' + e); });
              })));
            if (d.own_threshold != null) th.appendChild(H.statTile('mine at ≤', String(d.own_threshold), null, 'muted'));
            body.appendChild(th);
            if (lp && lp.started) {
              body.appendChild(tiles([
                ['as proxy', H.fmtInt(lp.submitting || 0), null, (lp.submitting || 0) ? 'live' : 'muted'],
                ['as pheral', H.fmtInt(lp.reporting || 0), null, (lp.reporting || 0) ? 'live' : 'muted'],
                ['for bounty', H.fmtInt(lp.paid || 0), null, (lp.paid || 0) ? 'live' : 'muted'],
                ['finished', H.fmtInt(d.helped || 0)],
                ['sent to the cluster', H.fmtInt(d.reported || 0)],
              ]));
            }
          });

        if (folds.childNodes.length) host.appendChild(folds);
      }).catch(function (e) { fail(host, 'crew', e); });
    },
  });

  /* denom -> the bank's own row for it (display_name, guild_id, exponent),
   * learned from `mcp_inventory` whenever a card that pays renders. A denom
   * the bank has never shown us is printed as itself: never invented. */
  var DENOM_REGISTRY = {};
  function denomLabel(denom) {
    var d = String(denom || '');
    if (d === 'ualpha') return 'Alpha';
    var info = DENOM_REGISTRY[d];
    if (info && info.display_name) return info.display_name + (info.guild_id ? ' (' + info.guild_id + ')' : '');
    var m = /^uguild\.(\d+-\d+)$/.exec(d);
    return m ? 'Guild token (' + m[1] + ')' : d;
  }
  function amt(base, denom) {
    var n = Number(base) || 0;
    var U = window.StructsUnits;
    var d = String(denom || 'ualpha');
    if (d === 'ualpha' && U) return U.fmtAlpha(n);
    var info = DENOM_REGISTRY[d];
    if (info && info.exponent) return H.fmtNum(n / Math.pow(10, info.exponent)) + ' ' + denomLabel(d);
    return H.fmtInt(n) + ' ' + denomLabel(d);
  }
  /* What you can pay in: Alpha, then every guild token the bank holds for
   * you, and your own guild's even at a zero balance — plus whatever the
   * saved terms already name, so an old choice is never silently dropped. */
  function tokenOptions(myGuild, current) {
    var opts = [{ value: 'ualpha', label: 'Alpha' }];
    var seen = { ualpha: true };
    Object.keys(DENOM_REGISTRY).forEach(function (den) {
      if (den.indexOf('uguild.') !== 0 || seen[den]) return;
      seen[den] = true;
      opts.push({ value: den, label: denomLabel(den) });
    });
    if (myGuild && !seen['uguild.' + myGuild]) {
      seen['uguild.' + myGuild] = true;
      opts.push({ value: 'uguild.' + myGuild, label: denomLabel('uguild.' + myGuild) });
    }
    if (current && !seen[current]) opts.push({ value: current, label: denomLabel(current) });
    return opts;
  }
  function plural(n, one) { return H.fmtInt(n) + ' ' + one + (Number(n) === 1 ? '' : 's'); }

  function shortRoom(id) {
    var s = String(id || '');
    var cut = s.indexOf(':');
    return (cut > 0 ? s.slice(0, cut) : s).replace(/^!/, '');
  }

  /* A button that asks before it acts, in place.
   *
   * Deliberately NOT `confirmModal`: a full-screen scrim for "open your work
   * to your guild" is heavier than the decision, and the modal did not appear
   * at all when the crew card was driven in its own popped-out window
   * (reproduced three times against the running app, 2026-09-11; the same
   * click opens it in the jsdom harness, so the cause is the window, not this
   * code). An inline second click needs no overlay to be right.
   */
  function armed(spec) {
    var a = H.el('a', 'sui-screen-btn ' + (spec.destructive ? 'sui-mod-destructive' : 'sui-mod-primary'));
    a.href = 'javascript:void(0)';
    var label = H.el('span', null, spec.label);
    a.appendChild(label);
    if (spec.enabled === false) {
      a.classList.add('is-disabled');
      a.title = spec.confirm || '';
      return a;
    }
    var armedNow = false, timer = null;
    function disarm() {
      armedNow = false;
      label.textContent = spec.label;
      a.classList.remove('sui-mod-destructive');
      if (spec.destructive) a.classList.add('sui-mod-destructive');
      if (timer) { clearTimeout(timer); timer = null; }
    }
    a.addEventListener('click', function () {
      if (spec.toggle) { spec.toggle(); return; }
      if (!armedNow) {
        armedNow = true;
        label.textContent = spec.confirm || 'Sure?';
        // Arming that never expires is a button that stays a trap. Half a
        // minute is long enough to read it and short enough to forget safely.
        timer = setTimeout(disarm, 30000);
        return;
      }
      disarm();
      label.textContent = 'Working…';
      spec.run()
        .then(function () { if (spec.after) spec.after(); })
        .catch(function (e) { label.textContent = String(e); });
    });
    return a;
  }

  /* Choosing a person. The same search the Pay card uses, because "who" is
   * the same question here and a second way to answer it is a second thing to
   * learn. */
  function friendPicker(box, ctx, refresh) {
    box.innerHTML = '';
    var input = H.textBox('', 'name or 1-61');
    ['autocomplete', 'autocorrect', 'autocapitalize'].forEach(function (a) { input.setAttribute(a, 'off'); });
    input.setAttribute('spellcheck', 'false');
    var results = H.el('div');
    box.appendChild(H.field('Who', input));
    box.appendChild(results);
    var timer = null;
    function search() {
      var q = String(T.readControl(input) || '').trim();
      if (q.length < 2) { results.innerHTML = ''; return; }
      // A whole id needs no search: it IS the answer.
      if (/^1-\d+$/.test(q)) { show([{ player_id: q, name: q }]); return; }
      invoke('mcp_player_search', { query: q })
        .then(function (r) { show((r && (r.players || r.results)) || []); })
        .catch(function (e) { results.innerHTML = ''; results.appendChild(H.alertLine(String(e), 'icon-alert')); });
    }
    function show(rows) {
      results.innerHTML = '';
      rows.slice(0, 6).forEach(function (r) {
        var pc = PC();
        results.appendChild(H.resultRow({
          portrait: pc ? pc.portrait(r.pfp || r.pfp_attrs) : null,
          icon: pc ? null : 'icon-member',
          title: String(r.name || r.player_id), subtitle: String(r.player_id),
          action: armed({
            label: 'Contribute',
            confirm: 'Contribute to ' + (r.name || r.player_id) + '?',
            run: function () { return invoke('crew_help_player', { playerId: r.player_id, openMyWork: false }); },
            after: refresh || function () { T.refresh(ctx.id, true); },
          }),
        }));
      });
    }
    input.addEventListener('input', function () {
      if (timer) clearTimeout(timer);
      timer = setTimeout(search, 250);
    });
  }

  // ── CREW PAY ──────────────────────────────────────────────────────────
  //
  // What the crew has earned and what it has been paid. The ledger is written
  // from the chain's own `EventHashSuccess` receipts, never from a message, so
  // every row here names a transaction that can be looked up.
  T.register('crewpay', {
    label: 'Bounty',
    describe: function (p) { return 'Bounty' + (p && p.room ? ' · ' + shortRoom(p.room) : ''); },
    cadenceMs: 30000,
    params: [{ key: 'room', label: 'Cluster', kind: 'text', placeholder: 'helpers' }],
    render: function (host, p, ctx) {
      /* The bank beside the terms: every guild mints its own token and names
       * it, so "Guild token" was never a name — the choice is between
       * Alpha and each guild token you actually hold, called what its guild
       * calls it, with the guild id because two guilds may pick one name. */
      return Promise.all([
        invoke('crew_list'),
        invoke('mcp_inventory', { player: 'primary' }).catch(function () { return null; }),
      ]).then(function (both) {
        var d = both[0], inv = both[1];
        var crews = (d && d.crews) || [];
        ((inv && inv.assets) || []).forEach(function (a) {
          if (a && a.denom) DENOM_REGISTRY[a.denom] = a;
        });
        host.innerHTML = '';
        /* One door, for the ordinary case: the people finishing your work
         * over the bus are not linked to you at all, so no crew's terms
         * cover them. "Anyone who helps" is a terms-only crew — it grinds
         * for nobody — and it appears here like any other once made. */
        if (!crews.some(function (c) { return c.scope === 'anyone'; })) {
          var doors = H.el('div', 'tm-doors-row');
          doors.appendChild(armed({
            label: 'Send to pherals',
            confirm: 'Set what pherals are paid?',
            run: function () { return invoke('crew_pay_anyone', {}); },
            after: function () { T.setParams(ctx.id, { room: 'helpers' }); T.refresh(ctx.id, true); },
          }));
          host.appendChild(doors);
        }
        if (!crews.length) return;
        var room = (p && p.room) || crews[0].room_id;
        var crew = crews.filter(function (c) { return c.room_id === room; })[0] || crews[0];
        room = crew.room_id;
        if (crews.length > 1) {
          host.appendChild(H.navStrip(crews.map(function (c) {
            return { key: c.room_id, label: c.name || shortRoom(c.room_id) };
          }), room, function (k) { T.setParams(ctx.id, { room: k }); }));
        }
        return invoke('crew_ledger', { roomId: room }).then(function (l) {
          var pay = crew.pay || {};
          var plan = (l && l.plan) || [];
          var credits = (l && l.credits) || [];
          var due = plan.reduce(function (n, s) { return n + (s.amount_base || 0); }, 0);
          var den = pay.denom || 'ualpha';
          var open = FOLDS_OPEN[ctx.id] || (FOLDS_OPEN[ctx.id] = {});

          host.appendChild(tiles([
            ['owed', amt(l.owed_base || 0, den), null, (l.owed_base || 0) ? 'live' : 'muted'],
            ['this epoch', amt(l.spent_this_epoch || 0, den) + (pay.epoch_cap ? ' / ' + amt(pay.epoch_cap, den) : '')],
            ['due now', amt(due, den), null, due ? 'live' : 'muted'],
          ]));

          /* ── Terms, one row per setting ───────────────────────────
           * Label left, control right; a hint under the two that earn one.
           * Nothing here depends on the window's width. Saved as a whole
           * behind an armed button; the automatic switch saves on its own
           * because it is the one thing a player flips in a hurry. */
          cap(host, 'Terms');
          var draft = {
            denom: den, rate: pay.rate_per_difficulty || 0, per_helper_cap: pay.per_helper_cap || 0,
            epoch_cap: pay.epoch_cap || 0, min_payout: pay.min_payout || 0,
          };
          var unit = den === 'ualpha' ? 'μα' : denomLabel(den);
          function term(label, hint, control) {
            var row = H.el('div', 'tm-term');
            var l = H.el('div', 'tm-term-l');
            l.appendChild(H.el('span', 'fstat-l', label));
            if (hint) l.appendChild(H.el('span', 'fstat-l is-hint', hint));
            row.appendChild(l);
            var c = H.el('div', 'tm-term-c');
            c.appendChild(control);
            row.appendChild(c);
            return row;
          }
          function num(key) {
            var tb = H.textBox(String(draft[key] || 0), '0', function (v) { draft[key] = Number(String(v).replace(/[^0-9.]/g, '')) || 0; });
            tb.size = 7;
            var c = H.el('span');
            c.appendChild(tb);
            c.appendChild(H.el('span', 'fstat-l', ' ' + unit));
            return c;
          }
          var terms = H.el('div', 'tm-terms');
          terms.appendChild(term('token', null, H.selectBox(den, tokenOptions(d.guild_id, den), function (v) { draft.denom = String(v || 'ualpha'); })));
          terms.appendChild(term('per difficulty', null, num('rate')));
          terms.appendChild(term('cap per pheral', 'per epoch', num('per_helper_cap')));
          terms.appendChild(term('cap per epoch', null, num('epoch_cap')));
          terms.appendChild(term('send once owed', 'batches payouts', num('min_payout')));
          var foot = H.el('div', 'tm-terms-foot');
          var auto = H.el('div', 'tm-doors-row');
          auto.style.marginTop = '0';
          auto.appendChild(H.checkbox(!!pay.enabled, 'send automatically', function (on) {
            crew.pay = Object.assign({}, pay, { enabled: on });
            invoke('crew_save', { crew: crew }).then(function () { T.refresh(ctx.id, true); })
              .catch(function (e) { Board.stamp && Board.stamp('Cluster: ' + e); });
          }));
          foot.appendChild(auto);
          foot.appendChild(armed({
            label: 'Save terms',
            confirm: 'Save these terms?',
            run: function () {
              crew.pay = { enabled: !!pay.enabled, denom: draft.denom, rate_per_difficulty: draft.rate,
                epoch_secs: pay.epoch_secs || 3600, epoch_cap: draft.epoch_cap,
                per_helper_cap: draft.per_helper_cap, min_payout: draft.min_payout };
              return invoke('crew_save', { crew: crew });
            },
            after: function () { T.refresh(ctx.id, true); },
          }));
          terms.appendChild(foot);
          host.appendChild(terms);

          /* ── Ledger, per pheral ─────────────────────────────────────
           * What each pheral is owed is the page's real content: proofs,
           * the difficulty those proofs cleared, the amount, and whether it
           * has been paid, is waiting, or sits under the floor. */
          var byPheral = {};
          credits.forEach(function (c) {
            var r = byPheral[c.helper_player] || (byPheral[c.helper_player] = { who: c.helper_player, proofs: 0, difficulty: 0, owed: 0, paid: 0, denom: c.denom });
            r.proofs += 1;
            r.difficulty += Number(c.difficulty) || 0;
            var total = Number(c.amount_base) || 0, part = Number(c.paid_base) || 0;
            if (c.settled_at) r.paid += total; else { r.paid += part; r.owed += Math.max(0, total - part); }
          });
          var floor = pay.per_helper_cap > 0 ? Math.min(pay.min_payout || 0, pay.per_helper_cap) : (pay.min_payout || 0);
          var ledger = Object.keys(byPheral).map(function (k) { return byPheral[k]; })
            .sort(function (a, b) { return (b.owed - a.owed) || (b.paid - a.paid); });
          if (ledger.length) {
            cap(host, 'History');
            var head = H.el('div', 'tm-ledger is-head');
            ['pheral', 'proofs', 'difficulty', 'owed', 'state'].forEach(function (t, i) {
              head.appendChild(H.el('div', 'fstat-l' + (i ? ' tm-ledger-r' : ''), t));
            });
            host.appendChild(head);
            ledger.forEach(function (r) {
              var state = r.owed > 0 && floor > 0 && r.owed < floor ? 'below floor' : r.owed > 0 ? 'owed' : 'paid';
              var mod = state === 'owed' ? 'is-owed' : state === 'paid' ? 'is-paid' : 'is-floor';
              var row = H.el('div', 'tm-ledger');
              row.appendChild(H.el('div', 'fstat-v', String(r.who)));
              row.appendChild(H.el('div', 'fstat-v tm-ledger-r', H.fmtInt(r.proofs)));
              row.appendChild(H.el('div', 'fstat-v tm-ledger-r', H.fmtInt(r.difficulty)));
              row.appendChild(H.el('div', 'fstat-v tm-ledger-r ' + mod, amt(r.owed > 0 ? r.owed : r.paid, r.denom || den)));
              row.appendChild(H.el('div', 'fstat-l tm-ledger-r ' + mod, state));
              host.appendChild(row);
            });
          }

          /* ── Settle: the button says what it will do ───────────────── */
          var settle = H.el('div', 'tm-doors-row');
          if (due > 0) {
            settle.appendChild(armed({
              label: 'Settle ' + amt(due, den) + ' to ' + plural(plan.length, 'pheral'),
              confirm: 'Send ' + amt(due, den) + ' now?',
              run: function () { return invoke('crew_settle', { roomId: room }); },
              after: function () { T.refresh(ctx.id, true); },
            }));
          } else {
            var held = (l.unconfirmed || []).length;
            settle.appendChild(H.el('span', 'fstat-l', held ? plural(held, 'payment') + ' unconfirmed' : ledger.length ? 'nothing due' : 'nobody has finished anything for you yet'));
          }
          host.appendChild(settle);

          /* ── Receipts, folded ───────────────────────────────────────── */
          if (credits.length) {
            var folds = H.el('div', 'tm-folds');
            var row = H.el('div', 'tm-fold');
            row.setAttribute('data-fold', 'receipts');
            row.appendChild(H.el('span', 'fstat-l', 'Receipts · ' + H.fmtInt(credits.length)));
            row.appendChild(H.el('span', 'fstat-l tm-fold-caret', open.receipts ? '▾' : '▸'));
            row.addEventListener('click', function () { open.receipts = !open.receipts; T.refresh(ctx.id, true); });
            folds.appendChild(row);
            if (open.receipts) {
              var body = H.el('div', 'tm-fold-body');
              credits.slice().sort(function (a, b) { return b.ts_ms - a.ts_ms; }).slice(0, 20).forEach(function (c) {
                body.appendChild(H.resultRow({
                  icon: c.category === 'refine' ? 'icon-refine' : 'icon-mine',
                  title: String(c.helper_player) + ' · ' + c.object_id,
                  subtitle: String(c.category) + ' · difficulty ' + c.difficulty,
                  chips: [
                    H.statTile('owed', amt(c.amount_base, c.denom)),
                    H.statTile('paid', c.settled_at ? 'yes' : 'no', null, c.settled_at ? 'ok' : 'muted'),
                  ],
                }));
              });
              folds.appendChild(body);
            }
            host.appendChild(folds);
          }
        });
      }).catch(function (e) { fail(host, 'cluster bounty', e); });
    },
  });

  T.register('pow', {
    label: 'Proof queue', describe: function () { return 'Proof queue'; }, cadenceMs: 5000,
    render: function (host, p, ctx) {
      return invoke('mcp_work').then(function (d) {
        host.innerHTML = '';
        var c = d.counts || {}, hc = d.hash_config || {};
        /* `done` was a tile that read 0 forever: a completed task reaps
         * itself, so the count it showed was of tasks caught mid-reap.
         * `running` is nearly as quiet — a GPU solve is tens of
         * milliseconds, so a poll almost never lands on one. What actually
         * says the engine is working is how much it has SOLVED, which the
         * same payload already carries. Live 2026-09-07: 0 running, 0 done,
         * 1,657 waiting, and 161 solves in the hour. */
        var solved = (Array.isArray(d.pow_stats) ? d.pow_stats : []).reduce(function (n, e) { return n + (e.solves || 0); }, 0);
        host.appendChild(tiles([
          ['running', H.fmtInt(c.running || 0), null, c.running ? 'live' : 'muted'],
          ['waiting', H.fmtInt(c.waiting || 0), null, (c.waiting || 0) > (hc.max_concurrent || 0) * 4 ? 'bad' : null],
          [['solved', '24h'], H.fmtInt(solved), null, solved ? 'ok' : 'bad'],
        ]));
        // Engine, difficulty and concurrency are three short facts, not three
        // sentences: as label/value rows they wrapped in a one-wide card.
        host.appendChild(tiles([
          [['difficulty', hc.auto_tune ? 'auto-tuned' : 'fixed'], hc.difficulty_start == null ? '—' : String(hc.difficulty_start), null,
            hc.difficulty_start != null && hc.difficulty_start > 32 ? 'bad' : null],
          ['concurrent', hc.max_concurrent == null ? '—' : String(hc.max_concurrent)],
          ['engine', String(hc.effective_engine || '?').toUpperCase(), null, hc.gpu_available ? 'ok' : 'muted'],
        ]));
        if (d.error) host.appendChild(H.alertLine(String(d.error), 'icon-alert'));
        // Hashing is the one engine a player may want to stop dead — a laptop
        // on battery, a machine needed for something else.
        var on = hc.enabled !== false;
        host.appendChild(doorRow([{ label: on ? 'Pause hashing' : 'Resume hashing', primary: !on, onClick: function () {
          invoke('mcp_config_set', { domain: 'hash', payload: { enabled: !on } })
            .then(function () { T.refresh(ctx.id, true); })
            .catch(function (e) { Board.stamp && Board.stamp('hash: ' + e); });
        } }]));
      }).catch(function (e) { fail(host, 'work', e); });
    },
  });
  T.register('solve', {
    label: 'Solve rate', describe: function () { return 'Solve rate · 24h'; }, cadenceMs: 30000,
    render: function (host) {
      return invoke('mcp_work').then(function (d) {
        host.innerHTML = '';
        var pow = d.pow_stats;
        if (pow && pow.error) { host.appendChild(H.stateBlock('error', 'solve stats unavailable: ' + pow.error)); return; }
        var engines = (Array.isArray(pow) ? pow : []).slice().sort(function (a, b) { return (b.solves || 0) - (a.solves || 0); });
        if (!engines.length) { host.appendChild(H.stateBlock('info', 'No solves in the last 24h.')); return; }
        engines.forEach(function (e) {
          var few = e.p90_duration_ms == null;
          host.appendChild(H.resultRow({
            icon: 'icon-computer', title: String(e.engine || '?').toUpperCase(), subtitle: H.fmtInt(e.solves) + ' solves',
            chips: [
              H.statTile('median', H.duration((e.median_duration_ms || 0) / 1000)),
              few ? null : H.statTile('p90', H.duration(e.p90_duration_ms / 1000)),
              // A difficulty alone says little; which way it is MOVING decides
              // whether the engine is keeping up with the chain.
              H.statTile('difficulty', e.median_difficulty == null ? '—' : String(e.median_difficulty)
                + (e.median_difficulty_prev == null ? '' : (e.median_difficulty > e.median_difficulty_prev ? ' ↑' : e.median_difficulty < e.median_difficulty_prev ? ' ↓' : '')),
                null, e.median_difficulty_prev == null ? null : (e.median_difficulty > e.median_difficulty_prev ? 'bad' : e.median_difficulty < e.median_difficulty_prev ? 'ok' : '')),
              H.statTile('hashrate', e.est_hashrate_hps == null ? '—' : H.fmtNum(e.est_hashrate_hps) + 'H/s', null, e.est_hashrate_hps == null ? 'muted' : ''),
            ].filter(Boolean),
          }));
        });
      }).catch(function (e) { fail(host, 'work', e); });
    },
  });
  T.register('tasks', {
    label: 'Proof tasks', defaultWidth: 2,
    describe: function (p) { return 'Proof tasks' + (p.type ? ' · ' + p.type : '') + (p.status ? ' · ' + p.status : ''); },
    params: [
      { key: 'type', label: 'Type', kind: 'choice', options: [{ value: '', label: 'all types' }, { value: 'MINE', label: 'Mine' }, { value: 'REFINE', label: 'Refine' }, { value: 'BUILD', label: 'Build' }, { value: 'RAID', label: 'Raid' }] },
      { key: 'status', label: 'Status', kind: 'choice', options: [{ value: '', label: 'any status' }, { value: 'running', label: 'running' }, { value: 'waiting', label: 'waiting' }, { value: 'completed', label: 'completed' }] },
    ],
    cadenceMs: 5000,
    render: function (host, p, ctx) {
      return invoke('mcp_work').then(function (d) {
        host.innerHTML = '';
        var all = (d.tasks || []).filter(function (t) {
          if (p.type && t.task_type !== p.type) return false;
          if (p.status && String(t.status) !== p.status) return false;
          return true;
        });
        // Finished proofs are history, not a queue: out of the way unless
        // asked for, and the caption says how many were set aside.
        var done = p.status ? 0 : all.filter(function (t) { return String(t.status) === 'completed'; }).length;
        var rows = p.status ? all : all.filter(function (t) { return String(t.status) !== 'completed'; });
        // Running first (most advanced at the top), then waiting, then done.
        var ORDER = { running: 0, waiting: 1, completed: 2 };
        rows.sort(function (a, b) {
          var sa = ORDER[a.status] == null ? 1 : ORDER[a.status], sb = ORDER[b.status] == null ? 1 : ORDER[b.status];
          return sa !== sb ? sa - sb : pct(b.percent_complete) - pct(a.percent_complete);
        });
        cap(host, rows.length + ' task' + (rows.length === 1 ? '' : 's')
          + (rows.length > 25 ? ' · showing 25 of ' + rows.length : '')
          + (done ? ' · ' + done + ' finished hidden' : ''));
        if (!rows.length) { host.appendChild(H.stateBlock('info', 'Nothing in the queue.')); return; }
        // One task row from the catalogue (structs-cards.js): the struct's
        // art or the task glyph, the id, progress, difficulty of 64, the eta.
        var table = H.resultTable();
        rows.slice(0, 25).forEach(function (t) {
          table.appendChild(window.StructsCards.task.row({
            id: t.task_id || '?', type: t.task_type, status: String(t.status || 'waiting'),
            frac: pct(t.percent_complete) / 100, difficulty: t.current_difficulty, eta: t.eta,
            structType: t.struct_type_name || t.struct_type || null,
          }, {
            onClick: t.task_id ? function () { add('inspector', { id: String(t.task_id).split(':')[0] }); } : null,
            doors: String(t.status) === 'completed' ? [] : [
              { icon: 'icon-close', title: 'Cancel this proof', destructive: true, onClick: function () {
                invoke('stop_hash_task', { pid: t.task_id }).then(function () { T.refresh(ctx.id, true); })
                  .catch(function (e) { Board.stamp && Board.stamp('cancel: ' + e); });
              } },
            ],
          }));
        });
        host.appendChild(table);
      }).catch(function (e) { fail(host, 'work', e); });
    },
  });

  // ── Signing (mcp_tx_snapshot / mcp_tx_mutate) ────────────────────────────
  // One transaction row from the catalogue (structs-cards.js): rank, type,
  // signer, charge and attempts; the countdown in blocks; move and cancel as
  // doors. In flight has no doors.
  function txRow(t, pos, total, q, state, mutate) {
    var eta = q && q.etas && q.etas[t.id];
    var pctv = q && q.percents && q.percents[t.id];
    var doors = [];
    if (mutate && state === 'queued' && pos != null) {
      if (pos > 1) doors.push({ icon: 'icon-caret-up', title: 'Move up', onClick: function () { mutate('move_up', t.id); } });
      if (pos < total) doors.push({ icon: 'icon-caret-down', title: 'Move down', onClick: function () { mutate('move_down', t.id); } });
    }
    if (mutate && state !== 'flight') doors.push({ icon: 'icon-close', title: 'Cancel', destructive: true, onClick: function () { mutate('cancel', t.id); } });
    return window.StructsCards.tx.row({
      id: t.id, type: t.type_short || t.type_url || '?', signer: t.player_id || t.signer || null, position: pos,
      charge: t.charge_cost > 0 ? t.charge_cost : null, attempts: t.attempts, retryLimit: t.retry_limit, state: state,
      eta: eta && eta.blocksRemaining != null
        ? { text: eta.blocksRemaining + ' blk', frac: pctv != null ? pctv / 100 : 0, title: '~' + Math.max(0, Math.round((eta.etaMs || 0) / 1000)) + 's' }
        : (pctv != null ? { text: '', frac: pctv / 100 } : null),
    }, { doors: doors });
  }
  T.register('queue', {
    label: 'Signing queue',
    describe: function (p) { return 'Signing queue' + (p.signer ? ' · ' + p.signer : ''); },
    params: [{ key: 'signer', label: 'Signer', kind: 'id', kinds: [1], placeholder: 'any player' }],
    cadenceMs: 2500,
    render: function (host, p, ctx) {
      return invoke('mcp_tx_snapshot').then(function (d) {
        host.innerHTML = '';
        var q = d && d.queue;
        if (!q) { host.appendChild(H.alertLine('signing queue unavailable — sign in on the game window' + (d && d.queue_error ? ' (' + d.queue_error + ')' : ''), 'icon-alert')); return; }
        var mine = function (t) { return !p.signer || String(t.player_id || t.signer || '') === p.signer; };
        var aq = (q.action_queue || []).filter(mine), iq = (q.immediate_queue || []).filter(mine);
        host.appendChild(tiles([
          ['in flight', q.in_flight ? '1' : '0', null, q.in_flight ? 'live' : 'muted'],
          ['queued', H.fmtInt(aq.length), null, aq.length ? null : 'muted'],
          ['immediate', H.fmtInt(iq.length), null, iq.length ? 'live' : 'muted'],
        ]));
        var mutate = function (op, id) {
          invoke('mcp_tx_mutate', { op: op, id: id, newIndex: null }).then(function (r) {
            if (r && r.ok === false) Board.stamp && Board.stamp('refused — item is in flight or already gone');
            T.refresh(ctx.id, true);
          }).catch(function (e) { Board.stamp && Board.stamp('tx: ' + e); });
        };
        var table = H.resultTable();
        if (q.in_flight && mine(q.in_flight)) table.appendChild(txRow(q.in_flight, null, 0, null, 'flight', null));
        iq.forEach(function (t) { table.appendChild(txRow(t, null, 0, null, 'immediate', mutate)); });
        aq.forEach(function (t, i) { table.appendChild(txRow(t, i + 1, aq.length, q, 'queued', mutate)); });
        host.appendChild(table);
        /* An empty queue and a dead one look identical — three zeroes and a
         * line of grey text — and the queue drains between polls all day. The
         * last result is in the same snapshot, so say when signing last
         * happened rather than leaving the card to be read as broken. */
        if (!q.in_flight && !aq.length && !iq.length) {
          var last = ((d && d.history) || []).filter(function (h) { return !p.signer || String(h.player_id || h.context || '') === p.signer; })[0];
          host.appendChild(H.el('div', 'ops-muted', 'nothing waiting to sign' +
            (last ? ' · last signed ' + H.ago(last.ts_ms) + ' ago' : '')));
        }
      }).catch(function (e) { fail(host, 'tx', e); });
    },
  });
  T.register('results', {
    label: 'Tx results',
    describe: function (p) { return 'Tx results' + (p.outcome ? ' · ' + p.outcome : ''); },
    params: [
      { key: 'outcome', label: 'Outcome', kind: 'choice', options: [{ value: '', label: 'all' }, { value: 'success', label: 'success' }, { value: 'failed', label: 'failed' }, { value: 'skipped', label: 'skipped' }] },
      // On an 800-player roster one player's failures are invisible in a
      // shared list; this is how you ask about that player. (There is no
      // retry door: the queue has no retry op, and a history row keeps the
      // message type and the error but not the arguments, so there is nothing
      // to replay — you redo the action from the card that owns it.)
      { key: 'signer', label: 'Signer', kind: 'id', kinds: [1], placeholder: 'any player' },
    ],
    cadenceMs: 10000,
    render: function (host, p) {
      return invoke('mcp_tx_snapshot').then(function (d) {
        host.innerHTML = '';
        if (d && d.history_error) { host.appendChild(H.stateBlock('error', 'history unavailable: ' + d.history_error)); return; }
        var hist = (d && d.history) || [];
        var n = { success: 0, failed: 0, skipped: 0 };
        hist.forEach(function (h) { if (n[h.outcome] != null) n[h.outcome]++; else n.failed++; });
        host.appendChild(tiles([
          ['ok', H.fmtInt(n.success), null, 'ok'],
          ['failed', H.fmtInt(n.failed), null, n.failed ? 'bad' : 'muted'],
          ['skipped', H.fmtInt(n.skipped), null, 'muted'],
        ]));
        var rows = hist.filter(function (h) {
          if (p.outcome && !(p.outcome === 'failed' ? (h.outcome !== 'success' && h.outcome !== 'skipped') : h.outcome === p.outcome)) return false;
          if (p.signer && String(h.player_id || h.context || '') !== p.signer) return false;
          return true;
        });
        if (!rows.length) { host.appendChild(H.stateBlock('info', 'No recent transactions.')); return; }
        if (rows.length > 25) cap(host, 'showing 25 of ' + rows.length);
        var table = H.resultTable();
        rows.slice(0, 25).forEach(function (h) {
          var ok = h.outcome === 'success';
          var err = ok ? null : String(h.translated || h.raw_error || '').replace(/^failed to execute message; message index: \d+: /, '');
          table.appendChild(window.StructsCards.tx.row({
            id: h.id, type: String(h.action || '').replace(/^.*Msg/, '') || '?', signer: h.player_id || h.context || null,
            state: ok ? 'ok' : h.outcome === 'skipped' ? 'skipped' : 'failed', hash: h.tx_hash || null, ago: H.ago(h.ts_ms), error: err, attempts: h.attempts,
          }, { doors: h.tx_hash ? [{ icon: 'icon-copy', title: 'Copy the hash', onClick: function () { if (navigator.clipboard) navigator.clipboard.writeText(String(h.tx_hash)).catch(function () {}); } }] : [] }));
        });
        host.appendChild(table);
      }).catch(function (e) { fail(host, 'tx', e); });
    },
  });

  /* The one-object history card is the chart card now (board-terminal-chart.js);
   * a layout that saved a `series` card opens as a one-series chart. */

  /* ── A guild's people ────────────────────────────────────────────────────
   *
   * The guild card answers "how big is it". That is a statistic, not a
   * community. The questions a guild turns on are about PEOPLE: who is in it,
   * who is still playing, who has gone quiet, who can be reached — and every
   * row here carries the two doors that reach them, plus where we stand.
   *
   * Liveness is the block each player last acted on, so "quiet" is a fact
   * rather than an impression. A member we have never seen act says so
   * instead of being sorted as if they were the quietest.
   *
   * Membership rides on the same card: the requests waiting on the guild,
   * the invites it has out, and what was decided — each from
   * `terminal_guild_membership` (mcp/guild_membership.rs). A `guild-membership`
   * frame (the indexer publishes every application change on GRASS) re-reads
   * every open card that shows one, so an answer lands without a refresh.
   */
  var MB = { cards: {}, listening: false, tabs: {} };
  function mbWatch(ctx, host) {
    MB.cards[ctx.id] = host;
    if (MB.listening || !window.StructsEvents) return;
    MB.listening = true;
    window.StructsEvents.listen('guild-membership', function () {
      Object.keys(MB.cards).forEach(function (id) {
        var h = MB.cards[id];
        if (!h || !h.isConnected) { delete MB.cards[id]; return; }
        T.refresh(id, true);
      });
    });
  }
  var quietText = function (q) {
    return q == null ? 'never seen acting' : 'quiet ' + window.StructsUnits.fmtDuration(Math.round(q * 5.28));
  };
  var waitingText = function (iso) {
    var t = iso ? Date.parse(iso) : NaN;
    return isFinite(t) ? 'waiting ' + window.StructsUnits.fmtDuration(Math.max(0, Math.round((Date.now() - t) / 1000))) : null;
  };
  // A share before → after a join, amber when it falls below the joiner's
  // or the median member's draw is the caller's call (`warn`).
  var shareChange = function (now, after, warn) {
    var node = H.el('span');
    node.appendChild(document.createTextNode(H.fmtWatts(now)));
    node.appendChild(H.el('span', warn ? 'sui-text-warning' : '', ' → ' + (after == null ? 'Unavailable' : H.fmtWatts(after))));
    return node;
  };
  var POLICY_TEXT = { open: 'open', stake: 'stake to join', application: 'by request', 'invite only': 'invite only', 'rank sale': 'rank sale', closed: 'closed' };
  // One applicant: who they are, what they draw, how long they have waited.
  function applicantRow(a, doors) {
    // How long they have waited leads: the line truncates, and that is the
    // part an officer acts on.
    var sub = [];
    var waited = waitingText(a.since);
    if (waited) sub.push(waited);
    sub.push('draws ' + H.fmtWatts(a.draw_mw || 0), quietText(a.quiet_blocks), a.guild_id ? 'in ' + a.guild_id : 'no guild');
    var acts = (doors || []).map(function (d) {
      var b = H.el('a', 'sui-screen-btn ' + (d.primary ? 'sui-mod-primary' : 'sui-mod-secondary'), d.label);
      b.href = 'javascript:void(0)';
      b.addEventListener('click', function (ev) { ev.stopPropagation(); d.onClick(); });
      return b;
    });
    return window.StructsPlayerCard.row({
      id: a.player_id, name: a.name || a.player_id, pfp: a.pfp,
      presence: Board.presenceDot && Board.presenceDot(a.player_id),
      sub: sub.join(' · '),
    }, { onClick: function () { add('player', { id: a.player_id }); }, actions: acts });
  }
  T.register('members', {
    label: 'Guild members', defaultWidth: 2,
    describe: function (p) { return 'Members · ' + (p.id || 'your guild'); },
    params: [{ key: 'id', label: 'Guild', kind: 'id', kinds: [0], placeholder: '0-1' }],
    cadenceMs: 120000,
    render: function (host, p, ctx) {
      mbWatch(ctx, host);
      // REQUESTS with no id: your own guild, learnt from the board read.
      if (!p.id) {
        return invoke('terminal_guild_membership', { guildId: null }).then(function (b) {
          if (b && b.guild_id) T.setParams(ctx.id, { id: b.guild_id });
        }).catch(function (e) { host.innerHTML = ''; host.appendChild(H.stateBlock('info', String(e))); });
      }
      T.retitleGuild(ctx, 'Members · ', p.id);
      return Promise.all([
        invoke('terminal_guild_members', { guildId: p.id }).catch(function () { return { members: [] }; }),
        T.standingLists(),
        invoke('terminal_guild_membership', { guildId: p.id }).catch(function (e) { return { error: String(e) }; }),
      ]).then(function (res) {
        var d = res[0] || {}, lists = res[1], b = res[2] || {};
        host.innerHTML = '';
        var all = d.members || [];
        var me = b.me || {}, pol = b.policy || {}, power = b.power;
        var requests = b.requests || [], invites = b.invites || [], history = b.history || [];
        // 5.28s a block: a day is ~16,364 blocks.
        var DAY = 16364;
        var live = all.filter(function (m) { return m.quiet_blocks != null && m.quiet_blocks < DAY; });
        var reads = [
          ['members', H.fmtInt(d.count || all.length)],
          [['acted', 'in the last day'], H.fmtInt(live.length), null, live.length ? 'ok' : 'muted'],
          ['joining', POLICY_TEXT[pol.label] || '—', null, pol.label === 'closed' ? 'muted' : null],
        ];
        if (power) reads.push([['share', 'each, with one more'], shareChange(power.share_now_mw, power.share_after_mw, false), 'sui-icon-energy']);
        host.appendChild(tiles(reads));

        // Requests first when some wait on you: that is the work.
        var tab = MB.tabs[ctx.id] || (requests.length && me.can_answer ? 'requests' : 'roster');
        var items = [
          { key: 'roster', label: 'Roster' },
          { key: 'requests', label: 'Requests' + (requests.length ? ' ' + requests.length : '') },
          { key: 'invites', label: 'Invites' + (invites.length ? ' ' + invites.length : '') },
          { key: 'history', label: 'History' },
        ];
        host.appendChild(H.navStrip(items, tab, function (k) { MB.tabs[ctx.id] = k; T.refresh(ctx.id, true); }));
        var body = H.el('div', 'tm-members-tab');
        host.appendChild(body);

        if (tab === 'requests') {
          if (pol.request === 'closed') { body.appendChild(H.stateBlock('info', 'Requests closed.')); }
          else if (!requests.length) { body.appendChild(H.stateBlock('info', 'No requests waiting.')); }
          var rt = H.resultTable();
          requests.forEach(function (a) {
            var doors = me.can_answer ? [
              { label: 'Approve', primary: true, onClick: function () { guildDoor(p.id, 'approve', { player: a.player_id }, ctx); } },
              { label: 'Deny', onClick: function () { guildDoor(p.id, 'deny', { player: a.player_id }, ctx); } },
            ] : [];
            rt.appendChild(applicantRow(a, doors));
          });
          if (requests.length) body.appendChild(rt);
        } else if (tab === 'invites') {
          if (pol.invite === 'closed') body.appendChild(H.stateBlock('info', 'Invites closed.'));
          else if (!invites.length) body.appendChild(H.stateBlock('info', 'No invites out.'));
          var it = H.resultTable();
          invites.forEach(function (a) {
            var doors = me.can_invite ? [{ label: 'Withdraw', onClick: function () { guildDoor(p.id, 'invite_revoke', { player: a.player_id }, ctx); } }] : [];
            it.appendChild(applicantRow(a, doors));
          });
          if (invites.length) body.appendChild(it);
          if (me.can_invite) body.appendChild(doorRow([{ label: 'Invite', primary: true, onClick: function () { add('guildmember', { id: p.id }); } }]));
        } else if (tab === 'history') {
          if (b.history_error && !history.length) body.appendChild(H.stateBlock('info', 'History unavailable: ' + b.history_error));
          else if (!history.length) body.appendChild(H.stateBlock('info', 'Nothing decided yet.'));
          var ht = H.resultTable();
          history.forEach(function (h) {
            var when = h.updated_at ? new Date(h.updated_at).toLocaleString() : '';
            ht.appendChild(H.resultRow({
              title: h.player_id + ' · ' + h.join_type + ' ' + h.status,
              subtitle: [h.proposer && h.proposer !== h.player_id ? 'by ' + h.proposer : null, when].filter(Boolean).join(' · '),
              onClick: function () { add('player', { id: h.player_id }); },
            }));
          });
          if (history.length) body.appendChild(ht);
        } else {
          if (!all.length) { body.appendChild(H.stateBlock('info', 'No roster published for ' + p.id + '.')); }
          else {
            if (all.length > 30) cap(body, 'showing 30 of ' + all.length + ' · quietest last');
            var table = H.resultTable();
            all.slice(0, 30).forEach(function (m) {
              // The guild is this card's subject, so only standings about the
              // PERSON belong on their row.
              var stand = T.standingOf(lists, m.player_id, p.id, { personOnly: true });
              table.appendChild(window.StructsPlayerCard.row({
                id: m.player_id, name: m.name || m.player_id, pfp: m.pfp,
                presence: Board.presenceDot && Board.presenceDot(m.player_id),
                badge: stand ? stand.badge : null,
                sub: quietText(m.quiet_blocks),
                attn: stand ? stand.note : null,
              }, {
                onClick: function () { add('player', { id: m.player_id }); },
                actions: Board.reachActions ? Board.reachActions({ player_id: m.player_id, player_name: m.name }) : [],
              }));
            });
            body.appendChild(table);
          }
          var doors = [];
          if (me.can_set_rank || me.can_kick) doors.push({ label: 'Ranks and removals', onClick: function () { add('guildmember', { id: p.id }); } });
          if (!me.member && b.guild_id) doors.push({ label: 'Join', primary: true, onClick: function () { add('guild', { id: p.id }); } });
          if (doors.length) body.appendChild(doorRow(doors));
        }
      }).catch(function (e) { fail(host, 'members', e); });
    },
  });

  /* ── Your own applications ──────────────────────────────────────────────
   *
   * Invites to you and your requests, across every guild — the one place a
   * player would look. Accepting shows what the move does to your power
   * before it is signed (the preview carries it). An application the chain
   * never expires is still yours to withdraw.
   */
  T.register('guildinbox', {
    label: 'Guild invites', defaultWidth: 1,
    describe: function () { return 'Guild invites'; },
    params: [],
    cadenceMs: 120000,
    render: function (host, p, ctx) {
      mbWatch(ctx, host);
      return invoke('terminal_guild_inbox').then(function (d) {
        host.innerHTML = '';
        var invites = d.invites || [], requests = d.requests || [];
        host.appendChild(tiles([
          ['invites', H.fmtInt(invites.length), null, invites.length ? 'ok' : 'muted'],
          ['requests', H.fmtInt(requests.length), null, requests.length ? null : 'muted'],
          ['your guild', d.guild_id || '—'],
        ]));
        if (!invites.length && !requests.length) host.appendChild(H.stateBlock('info', 'No invites or requests.'));
        var row = function (a, doors) {
          var im = a.impact || {};
          var sub = [];
          if (a.join_type === 'invite' && a.proposer) sub.push('from ' + a.proposer);
          var waited = waitingText(a.since);
          if (waited) sub.push(waited);
          var line = H.el('div', 'tm-inbox-row');
          var tbl = H.resultTable();
          tbl.appendChild(H.resultRow({
            title: (a.guild_name ? a.guild_name + ' · ' : '') + a.guild_id,
            subtitle: sub.join(' · '),
            onClick: function () { add('guild', { id: a.guild_id }); },
          }));
          line.appendChild(tbl);
          var pw = H.el('div', 'fstat-l');
          pw.appendChild(document.createTextNode('power '));
          pw.appendChild(shareChange(im.share_now_mw, im.share_after_mw, im.online_after === false));
          if (im.online_after === false) pw.appendChild(H.el('span', 'sui-text-warning', ' · offline after joining'));
          line.appendChild(pw);
          line.appendChild(doorRow(doors));
          return line;
        };
        if (invites.length) cap(host, 'Invites to you');
        invites.forEach(function (a) {
          host.appendChild(row(a, [
            { label: 'Accept', primary: true, onClick: function () { guildDoor(a.guild_id, 'accept_invite', {}, ctx); } },
            { label: 'Decline', onClick: function () { guildDoor(a.guild_id, 'decline_invite', {}, ctx); } },
          ]));
        });
        if (requests.length) cap(host, 'Your requests');
        requests.forEach(function (a) {
          host.appendChild(row(a, [{ label: 'Withdraw', onClick: function () { guildDoor(a.guild_id, 'request_revoke', {}, ctx); } }]));
        });
      }).catch(function (e) { fail(host, 'guild invites', e); });
    },
  });

  /* ── BUILD: the last verb with no way in ─────────────────────────────────
   *
   * `build` takes a struct type, an ambit and a SLOT — and a slot number is
   * not something a person knows. Offered as a bare number it is a guess the
   * chain refuses, which is why the placement verbs were the last two the
   * Terminal could not reach. `terminal_build_slots` subtracts the occupied
   * slots from the planet's own per-ambit count, so what is offered is what
   * is free.
   *
   * The type list is the chain's (`mcp_struct_type_catalog`), filtered to
   * what can stand on a planet, and each carries its build charge — the cost
   * you are about to spend, named before you spend it.
   */
  var AMBIT_ORDER = ['space', 'air', 'land', 'water'];
  T.register('build', {
    label: 'Build a struct', defaultWidth: 1,
    describe: function (p) { return 'Build on ' + (p.id || '?'); },
    params: [{ key: 'id', label: 'Planet', kind: 'id', kinds: [2], placeholder: '2-15361' }],
    cadenceMs: 60000,
    render: function (host, p, ctx) {
      if (!p.id) { host.innerHTML = ''; host.appendChild(H.stateBlock('info', 'Configure this card with a planet id.')); return; }
      return Promise.all([
        invoke('terminal_build_slots', { planet: p.id }),
        invoke('terminal_struct_types').catch(function () { return []; }),
      ]).then(function (res) {
        var d = res[0] || {}, types = res[1] || [];
        host.innerHTML = '';
        var ambits = d.ambits || {};
        var freeAll = AMBIT_ORDER.reduce(function (n, a) { return n + (((ambits[a] || {}).free || []).length); }, 0);
        host.appendChild(tiles([
          ['planet', String(d.planet_id || p.id)],
          [['free slots', 'across every ambit'], H.fmtInt(freeAll), null, freeAll ? 'ok' : 'bad'],
          ['owner', String(d.owner || '—')],
        ]));
        // Which ambits have room, read across in the same order every time.
        var row = H.el('div', 'tm-ambits');
        row.appendChild(H.el('span', 'fstat-l', 'free'));
        AMBIT_ORDER.forEach(function (a) {
          var f = ((ambits[a] || {}).free || []).length, n = (ambits[a] || {}).slots || 0;
          var chip = H.el('span', 'tm-ambit' + (f ? ' is-on sc-ok' : ''));
          chip.textContent = a + ' ' + f + '/' + n;
          chip.title = f ? f + ' of ' + n + ' slots open' : 'full';
          row.appendChild(chip);
        });
        host.appendChild(row);
        if (!freeAll) { host.appendChild(H.stateBlock('info', 'Every slot on ' + (d.planet_id || p.id) + ' is taken.')); return; }
        var planetary = types.filter(function (t) { return String(t.category || '').toLowerCase() === 'planet'; });
        if (!planetary.length) planetary = types;
        var slot = H.el('div', 'tm-ticket-slot');
        host.appendChild(doorRow([{ label: 'Build', primary: true, onClick: function () {
          slot.innerHTML = '';
          slot.appendChild(ticket({
            cta: 'Build',
            // The slot choices FOLLOW the ambit: a slot number means nothing
            // without one, and offering a full ambit's numbers is offering a
            // refusal.
            fields: function (v) {
              var a = v.ambit || AMBIT_ORDER.filter(function (x) { return ((ambits[x] || {}).free || []).length; })[0];
              var free = (ambits[a] || {}).free || [];
              return [
                { key: 'struct_type', label: 'Type', kind: 'choice', value: v.struct_type,
                  options: planetary.map(function (t) { return { value: t.name, label: t.name + (t.build_charge ? ' · ' + t.build_charge + ' charge' : '') }; }) },
                { key: 'ambit', label: 'Ambit', kind: 'choice', value: a,
                  options: AMBIT_ORDER.filter(function (x) { return ((ambits[x] || {}).free || []).length; })
                    .map(function (x) { return { value: x, label: x }; }) },
                { key: 'slot', label: 'Slot', kind: 'choice', value: v.slot,
                  options: free.map(function (i) { return { value: String(i), label: 'slot ' + i }; }) },
              ];
            },
            confirm: function (v) {
              var t = planetary.filter(function (x) { return x.name === v.struct_type; })[0];
              return { title: 'Build a ' + (v.struct_type || '?') + '?', cta: 'Build', rows: [
                ['Planet', String(d.planet_id || p.id)],
                ['Where', (v.ambit || '?') + ' · slot ' + (v.slot == null ? '?' : v.slot)],
                ['Charge', t && t.build_charge ? String(t.build_charge) : '—'],
                ['Signing as', String(d.owner || 'primary')],
              ] };
            },
            submit: function (v) {
              if (!v.struct_type) return Promise.reject('choose a type');
              return invoke('mcp_struct_act', { player: d.owner || 'primary', action: 'build',
                args: { struct_type: v.struct_type, ambit: v.ambit, slot: Number(v.slot) || 0 } })
                .then(function (msg) { Board.stamp && Board.stamp(String(msg).split('\n')[0]); });
            },
            done: function () { T.refresh(ctx.id, true); },
          }));
        } }]));
        host.appendChild(slot);
      }).catch(function (e) { fail(host, 'build', e); });
    },
  });

  /* ── OPS: the verbs, on the struct in front of you ───────────────────────
   *
   * `mcp_action` exposes fourteen of the game's verbs — explore, mine, refine,
   * build, activate, deactivate, attack, defend, move_fleet, transfer, deploy,
   * raid, update_primary_reactor, resync — and exactly two of them had reached
   * a card: raid (from the target board) and refine (from the wallet). The
   * Terminal could see a struct sitting offline, and the only way to turn it
   * on was somewhere else.
   *
   * The verbs a struct can take depend on what it IS and what state it is in,
   * and the chain already tells us both (`matrix_refs`: built / online /
   * destroyed / type_name). So this offers only what would actually go
   * through, rather than a menu of refusals — and every one goes through the
   * ticket, so nothing is signed without a confirm that names it.
   *
   * A mine or refine cycle begins when the rig comes ONLINE (the ore clock is
   * the planet's, since v0.21.0), so `activate` is the economy's start button
   * and the explicit cycle verbs are for restarting one that has stopped.
   */
  /* Which verbs, and through WHICH command.
   *
   * Struct verbs go through `mcp_struct_act`, not `mcp_action`. Two reasons,
   * both of which matter on a roster of virtual players: it takes the acting
   * PLAYER (so a rig owned by a worker is switched on by that worker, not by
   * the primary), and it carries an allowlist of struct verbs the map offers
   * — including `defense_clear`, `stealth_*` and `build_cancel`, which
   * `mcp_action` does not expose at all. `mine` and `refine` are the two that
   * are NOT struct actions in that sense — they start a proof — so those keep
   * the `mcp_action` path.
   */
  /* Only the ambits this hull may enter AND that have a slot open. An ambit
   * it cannot occupy is not a choice, and neither is a full one. */
  function DEPLOY_OPEN(d) {
    var ambits = (d || {}).ambits || {};
    return AMBIT_ORDER.filter(function (a) {
      var x = ambits[a] || {};
      return x.allowed !== false && (x.free || []).length;
    }).map(function (a) {
      var x = ambits[a] || {};
      return { value: a, label: a + ' · ' + x.free.length + '/' + x.slots + ' open' + (x.here ? ' · here now' : '') };
    });
  }

  function structVerbs(ref) {
    if (!ref || ref.destroyed) return [];
    var name = String(ref.type_name || '');
    var mines = /Extractor|Mining/i.test(name);
    var refines = /Refinery|Refine/i.test(name);
    var out = [];
    if (!ref.built) {
      // The build proof is the hasher's; what a person can do to an unbuilt
      // struct is call it off.
      out.push({ verb: 'build_cancel', label: 'Cancel the build', danger: true, args: function () { return { struct_id: ref.id }; } });
      return out;
    }
    if (ref.online) out.push({ verb: 'deactivate', label: 'Take offline', danger: true, args: function () { return { struct_id: ref.id }; } });
    else out.push({ verb: 'activate', label: 'Bring online', args: function () { return { struct_id: ref.id }; } });
    // A cycle begins when the rig comes online; these restart one that stopped.
    if (mines && ref.online) out.push({ verb: 'mine', via: 'action', label: 'Start a mine cycle', args: function () { return { struct_id: ref.id }; } });
    if (refines && ref.online) out.push({ verb: 'refine', via: 'action', label: 'Start a refine cycle', args: function () { return { struct_id: ref.id }; } });
    out.push({
      verb: 'defend', label: 'Defend another struct',
      fields: [{ key: 'protected_id', label: 'Protect', placeholder: '5-…' }],
      args: function (v) { return { defender_id: ref.id, protected_id: v.protected_id }; },
      needs: 'protected_id',
    });
    out.push({ verb: 'defense_clear', label: 'Stop defending', args: function () { return { defender_id: ref.id }; } });
    /* Reposition — `deploy` is `struct_move`, the verb behind the reach
     * doctrine: you win by standing in an ambit the enemy neither reaches nor
     * occupies. The destination is not free-text. `prepare` reads which ambits
     * this hull may enter and which slots are open where it stands, so the
     * form offers legal moves only. */
    out.push({
      verb: 'deploy', label: 'Reposition',
      prepare: function () { return invoke('terminal_deploy_slots', { id: ref.id }); },
      fields: function (v, d) {
        var open = DEPLOY_OPEN(d);
        var a = v.ambit || (open[0] || {}).value;
        var free = ((((d || {}).ambits || {})[a]) || {}).free || [];
        return [
          { key: 'ambit', label: 'Ambit', kind: 'choice', value: a, options: open },
          { key: 'slot', label: 'Slot', kind: 'choice', value: v.slot,
            options: free.map(function (i) { return { value: String(i), label: 'slot ' + i }; }) },
        ];
      },
      rows: function (v, d) {
        return [
          ['From', (d && d.ambit ? d.ambit + ' · slot ' + d.slot : '—')],
          ['To', (v.ambit || '?') + ' · slot ' + (v.slot == null ? '?' : v.slot)],
          ['Charge', d && d.move_charge != null ? String(d.move_charge) : '—'],
        ];
      },
      args: function (v) { return { struct_id: ref.id, ambit: v.ambit, slot: Number(v.slot) || 0 }; },
      needs: 'ambit',
    });
    out.push({
      verb: 'attack', label: 'Attack', danger: true,
      fields: [
        { key: 'target_id', label: 'Target', placeholder: '5-…' },
        { key: 'weapon', label: 'Weapon', kind: 'choice', options: [{ value: 'primary', label: 'primary' }, { value: 'secondary', label: 'secondary' }] },
      ],
      args: function (v) { return { attacker_id: ref.id, target_id: v.target_id, weapon: v.weapon || 'primary' }; },
      needs: 'target_id',
    });
    return out;
  }
  T.register('ops', {
    label: 'Act on a struct', defaultWidth: 1,
    describe: function (p) { return 'Act on ' + (p.id || '?'); },
    params: [{ key: 'id', label: 'Struct', kind: 'id', kinds: [5], placeholder: '5-4559' }],
    cadenceMs: 30000, usesRefs: true,
    render: function (host, p, ctx) {
      host.innerHTML = '';
      if (!p.id) { host.appendChild(H.stateBlock('info', 'Configure this card with a struct id.')); return; }
      var R = T.ensureRefs && T.ensureRefs();
      if (!R) { host.appendChild(H.stateBlock('error', 'Reference cards not loaded.')); return; }
      var ref = R.cards[p.id];
      if (!ref) { R.wantRefs([p.id]); host.appendChild(H.stateBlock('info', 'Looking up ' + p.id + '…')); return; }
      host.appendChild(window.StructsCards.struct.row({
        id: ref.id, type: ref.type_name, ambit: ref.ambit, location: ref.planet_id,
        health: ref.health, maxHealth: ref.health, online: ref.online, built: ref.built,
        destroyed: ref.destroyed, attn: ref.work_text || null,
      }, { onClick: function () { add('inspector', { id: ref.id }); } }));
      var verbs = structVerbs(ref);
      if (!verbs.length) {
        host.appendChild(H.stateBlock('info', ref.destroyed ? 'Destroyed — nothing to do.' : 'Not built yet — the build proof finishes it.'));
        return;
      }
      var slot = H.el('div', 'tm-ticket-slot');
      host.appendChild(doorRow(verbs.map(function (v) {
        /* Some verbs need a read before they can even draw their form —
         * Reposition cannot offer an ambit until it knows which ones this hull
         * may enter and which slots are open. The door does that read, so a
         * form is never a free-text guess at something the chain will refuse. */
        var draw = function (d) {
          slot.innerHTML = '';
          slot.appendChild(ticket({
            cta: v.label, danger: v.danger,
            fields: typeof v.fields === 'function' ? function (vals) { return v.fields(vals, d); } : (v.fields || []),
            confirm: function (vals) {
              if (v.needs && !vals[v.needs]) return null;
              return { title: v.label + '?', cta: v.label, rows: [['Struct', ref.id + ' · ' + (ref.type_name || '?')], ['Signing as', ref.owner || 'primary']]
                .concat(v.rows ? v.rows(vals, d) : Object.keys(vals).map(function (k) { return [k.replace(/_/g, ' '), String(vals[k] || '—')]; })) };
            },
            submit: function (vals) {
              if (v.needs && !vals[v.needs]) return Promise.reject(v.needs.replace(/_/g, ' ') + ' required');
              /* AS the struct's owner. Signing a worker's rig as the primary
               * is a permission error at best and the wrong account at
               * worst — the owner is on the reference record, so use it. */
              var call = v.via === 'action'
                ? invoke('mcp_action', { action: v.verb, args: v.args(vals) })
                : invoke('mcp_struct_act', { player: ref.owner || 'primary', action: v.verb, args: v.args(vals) });
              return call.then(function (msg) { Board.stamp && Board.stamp(String(msg).split('\n')[0]); });
            },
            done: function () { T.refresh(ctx.id, true); },
          }));
        };
        return { label: v.label, primary: !v.danger, onClick: function () {
          if (!v.prepare) { draw(null); return; }
          slot.innerHTML = '';
          slot.appendChild(H.stateBlock('info', 'Reading where it can go…'));
          v.prepare().then(draw).catch(function (e) {
            slot.innerHTML = '';
            slot.appendChild(H.stateBlock('error', String((e && e.message) || e)));
          });
        } };
      })));
      host.appendChild(slot);
    },
  });

  /* ── GRID RISK: what the chain destroys, and in what order ───────────────
   *
   * Two mechanics decide whether an infrastructure position holds, and no
   * card showed either.
   *
   * **GridCascade.** `grid_context.go:111` — if an object's load exceeds its
   * capacity, the keeper DESTROYS its outgoing allocations, in creation
   * order, until load fits again. Not throttles: destroys. So the question an
   * operator actually has is "if I lose capacity, what goes, and in what
   * order" — and the answer is a list the chain has already decided.
   *
   * **Dilution.** `connectionCapacity = (capacity − load) / connectionCount`
   * is recomputed on every connect, so each new player on a substation
   * SHRINKS everyone else's share. A player whose own margin looks fine can
   * be one connection away from a brownout they did not cause.
   *
   * Both are arithmetic on data `mcp_allocations` already returns.
   */
  var allocSeq = function (id) { var m = /-(\d+)$/.exec(String(id || '')); return m ? Number(m[1]) : Infinity; };
  var ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
  T.register('brownout', {
    label: 'Grid risk', defaultWidth: 2,
    describe: function () { return 'Grid risk'; },
    cadenceMs: 30000,
    render: function (host, p, ctx) {
      return invoke('mcp_allocations').then(function (d) {
        host.innerHTML = '';
        if (d && d._err) { host.appendChild(H.stateBlock('error', 'allocations unavailable: ' + d._err)); return; }
        var b = (d && d.budget) || {};
        var mine = ((d && d.allocations) || []).slice().sort(function (x, y) { return allocSeq(x.id) - allocSeq(y.id); });
        var routed = mine.reduce(function (n, a) { return n + (Number(a.power_mw) || 0); }, 0);
        var head = Number(b.allocatable_mw) || 0;
        host.appendChild(tiles([
          ['capacity', H.fmtWatts(b.capacity_mw || 0), 'sui-icon-energy'],
          [['routed out', 'load'], H.fmtWatts(routed), null, routed > (b.capacity_mw || 0) ? 'bad' : null],
          [['headroom', 'before a cascade'], H.fmtWatts(head), null, head <= 0 ? 'bad' : head < routed * 0.1 ? 'warn' : 'ok'],
          [['structs', b.online === false ? 'OFFLINE' : 'online'], H.fmtWatts(b.structs_load_mw || 0), null, b.online === false ? 'bad' : 'muted'],
        ]));
        /* The order the chain would destroy them in, with what each one sheds.
         * Reading down, an operator sees exactly how much capacity they can
         * lose before a given allocation goes. */
        if (mine.length) {
          var shed = 0;
          var table = H.resultTable();
          mine.forEach(function (a, i) {
            var power = Number(a.power_mw) || 0;
            shed += power;
            table.appendChild(window.StructsCards.row({
              kind: 'allocation',
              emblem: window.StructsCards.emblem.glyph(a.locked ? 'icon-key' : 'sui-icon-energy', 'sm', i === 0 ? 'enemy' : 'secondary'),
              title: (a.type || 'allocation') + ' → ' + (a.destination_id || '?'), id: a.id,
              sub: a.source_object_id ? 'from ' + a.source_object_id : null,
              attn: (ORDINAL[i] || (i + 1) + 'th') + ' to go',
              readings: [
                { value: H.fmtWatts(power), icon: 'sui-icon-energy', title: 'Power this allocation carries' },
                { value: H.fmtWatts(shed), icon: 'sui-icon-md icon-alert', title: 'Capacity you can lose before this one goes: everything above it, and it' },
              ],
            }, { onClick: function () { add('allocations', {}); } }));
          });
          host.appendChild(table);
        } else {
          host.appendChild(H.stateBlock('info', 'Nothing routed out — no allocation of ours can cascade.'));
        }
        /* And the other half: every substation's share, and what one more
         * connection does to it. */
        var subs = ((d && d.substations) || []).filter(function (x) { return (Number(x.connection_count) || 0) > 0; });
        subs.sort(function (x, y) { return (Number(x.connection_capacity_mw) || 0) - (Number(y.connection_capacity_mw) || 0); });
        if (subs.length) {
          cap(host, 'substations · thinnest share first');
          var st = H.resultTable();
          subs.slice(0, 12).forEach(function (x) {
            var free = Math.max(0, (Number(x.capacity_mw) || 0) - (Number(x.load_mw) || 0));
            var count = Number(x.connection_count) || 0;
            // v0.23: the share is held at the station's per-player cap, so a
            // capped station loses nothing to one more until the uncapped
            // share falls under the cap.
            var max = Number(x.connection_max_mw) || 0;
            var held = function (v) { return max > 0 ? Math.min(v, max) : v; };
            var now = Number(x.connection_capacity_mw) || held(count ? free / count : 0);
            var next = held(free / (count + 1));
            st.appendChild(window.StructsCards.substation.row({
              id: x.id, guild: x.name || null, load: Number(x.load_mw) || 0, capacity: Number(x.capacity_mw) || 0,
              connections: count, perConnection: H.fmtWatts(now),
              cap: max > 0 ? H.fmtWatts(max) : null,
              fmt: H.fmtWatts,
              attn: now <= 0 ? 'nothing left to share' : now - next > 0 ? '−' + H.fmtWatts(now - next) + ' with one more' : 'holds with one more',
            }, { onClick: function () { add('inspector', { id: x.id }); } }));
          });
          host.appendChild(st);
        }
      }).catch(function (e) { fail(host, 'grid risk', e); });
    },
  });

  /* ── SCOUT: the ambit they neither reach nor occupy ──────────────────────
   *
   * The one computed answer that decides fights. Every fleet weapon in the
   * game does 2 damage, so hulls differ by REACH, not firepower — and a
   * counter only fires when the defender's weapon reaches your ambit or the
   * defender is standing in it. Attack from an ambit that is neither and the
   * shot is free.
   *
   * Nobody can union nine hulls' weapon reach in their head while a raid's
   * four-minute window runs. Rust does it (`terminal_scout`, off the same
   * doctrine the strike planner uses); this reads it out.
   */
  var AMBIT_ICON = { space: 'icon-ambit-space', air: 'icon-ambit-air', land: 'icon-ambit-land', water: 'icon-ambit-water' };
  var AMBITS = ['space', 'air', 'land', 'water'];
  function ambitRow(label, list, tone, title) {
    var r = H.el('div', 'tm-ambits');
    var cap = H.el('span', 'fstat-l', label);
    r.appendChild(cap);
    AMBITS.forEach(function (a) {
      var on = (list || []).indexOf(a) >= 0;
      var chip = H.el('span', 'tm-ambit' + (on ? ' is-on ' + (tone || '') : ''));
      chip.textContent = a;
      chip.title = title || '';
      r.appendChild(chip);
    });
    return r;
  }
  function scoutSide(host, label, side, exposure) {
    if (!side || !side.count) return;
    var head = H.el('div', 'tm-cap');
    head.appendChild(H.el('span', 'fstat-l', label + ' · ' + side.count + ' live hull' + (side.count === 1 ? '' : 's')));
    host.appendChild(head);
    /* The free ambits FIRST — it is the answer, and everything under it is
     * the working. Nothing free is itself the finding: there is no safe
     * angle on this fleet. */
    host.appendChild(ambitRow('free', side.free, 'sc-ok', 'They neither reach nor stand in this ambit — a shot from here takes no counter'));
    if (!(side.free || []).length) host.appendChild(H.alertLine('No free ambit — every angle takes a counter.', 'icon-alert'));
    host.appendChild(ambitRow('they reach', side.reaches, 'sc-bad-text', 'Their weapons cover this ambit'));
    host.appendChild(ambitRow('they stand in', side.occupies, 'sc-bad-text', 'A hull standing here counters regardless of what its weapon reaches'));
    if (side.command && side.command.id) {
      // Killing it strands the fleet: no Command Ship, no raid, no movement.
      host.appendChild(H.row('Command ship', String(side.command.type || '?') + ' ' + side.command.id
        + ' · ' + String(side.command.ambit || '?')
        + (side.command.health != null ? ' · ' + side.command.health + '/' + side.command.max_health + ' HP' : ''), 'icon-alert'));
    }
    var table = H.resultTable();
    (side.hulls || []).forEach(function (h) {
      table.appendChild(window.StructsCards.struct.row({
        id: h.id, type: h.type, ambit: h.ambit, health: h.health, maxHealth: h.max_health,
        online: h.online, built: true, destroyed: false,
        // What this hull can shoot at, which is the only thing that decides
        // whether it can punish you — every fleet weapon does the same damage.
        attn: (h.is_command ? 'COMMAND · ' : '') + ((h.reaches || []).length ? 'reaches ' + h.reaches.join(' ') : 'reaches nothing'),
      }, { onClick: function () { add('inspector', { id: h.id }); } }));
    });
    host.appendChild(table);
    if (exposure) {
      var ex = H.el('div', 'tm-ambits');
      ex.appendChild(H.el('span', 'fstat-l', 'counters from'));
      AMBITS.forEach(function (a) {
        var n = Number(exposure[a] || 0);
        var chip = H.el('span', 'tm-ambit' + (n ? ' is-on sc-bad-text' : ' is-on sc-ok'));
        chip.textContent = a + ' ' + n;
        chip.title = n ? n + ' of their hulls would counter a shot fired from ' + a : 'A shot from ' + a + ' takes no counter';
        ex.appendChild(chip);
      });
      host.appendChild(ex);
    }
  }
  T.register('scout', {
    label: 'Scout a target', defaultWidth: 2,
    describe: function (p) { return 'Scout ' + (p.id || '?'); },
    params: [{ key: 'id', label: 'Planet or fleet', kind: 'id', kinds: [2, 9], placeholder: '2-15361' }],
    cadenceMs: 30000,
    render: function (host, p) {
      if (!p.id) { host.innerHTML = ''; host.appendChild(H.stateBlock('info', 'Configure this card with a planet or fleet id.')); return; }
      return Promise.all([invoke('terminal_scout', { target: p.id }), T.standingLists()]).then(function (res) {
        var d = res[0];
        host.innerHTML = '';
        /* Who holds this, and where we stand with them — BEFORE the hulls.
         * The automation obeys these lists; a person about to raid should see
         * what the automation sees, and "off-limits" is a thing you find out
         * before you look at their fleet, not after. */
        var stand = T.standingOf(res[1], d.owner, null);
        if (d.owner) {
          host.appendChild(window.StructsPlayerCard.row({
            id: d.owner, name: d.owner_name || d.owner, sub: 'holds ' + (d.planet_id || p.id),
            badge: stand ? stand.badge : null, attn: stand ? stand.note : null,
            err: !!(stand && stand.badge && stand.badge.text === 'OFF-LIMITS'),
          }, { actions: Board.reachActions ? Board.reachActions({ player_id: d.owner, player_name: d.owner_name }) : [] }));
        }
        host.appendChild(tiles([
          ['shield', d.shield == null ? '—' : H.fmtInt(d.shield), null, Number(d.shield) ? null : 'ok'],
          ['ore', d.stored_ore == null ? '—' : H.fmtOre(d.stored_ore)],
          [['defenders', 'live hulls'], H.fmtInt((d.defender && d.defender.count) || 0)],
          [['raiders', 'live hulls'], H.fmtInt((d.attacker && d.attacker.count) || 0), null, (d.attacker && d.attacker.count) ? 'bad' : 'muted'],
        ]));
        scoutSide(host, 'Holding ' + (d.planet_id || p.id), d.defender, d.defender && d.defender.exposure);
        scoutSide(host, 'Raiding it', d.attacker, d.attacker && d.attacker.exposure);
        if (!(d.defender && d.defender.count) && !(d.attacker && d.attacker.count)) {
          host.appendChild(H.stateBlock('info', 'Nothing live on ' + (d.planet_id || p.id) + '.'));
        }
      }).catch(function (e) { fail(host, 'scout', e); });
    },
  });

  // ── Power (mcp_energy / mcp_infusions / mcp_allocations) ─────────────────
  T.register('grid', {
    label: 'Guild power', describe: function () { return 'Guild power'; }, cadenceMs: 30000,
    render: function (host, p, ctx) {
      return invoke('mcp_energy').then(function (d) {
        host.innerHTML = '';
        var g = (d && d.guild) || {};
        var sub = H.scaleSet([g.sub_capacity_mw, g.sub_load_mw], 'power');
        host.appendChild(tiles([
          ['capacity', sub.fmt(g.sub_capacity_mw || 0), 'sui-icon-energy'],
          ['load', sub.fmt(g.sub_load_mw || 0), null, (g.sub_load_mw || 0) > (g.sub_capacity_mw || 0) * 0.9 ? 'bad' : null],
          ['connections', H.fmtInt(g.sub_connection_count || 0)],
        ]));
        host.appendChild(H.row('Per connection', H.fmtWatts(g.sub_connection_capacity_mw || 0) + ' → ' + H.fmtWatts(g.share_if_one_more_mw || 0) + ' with one more'));
        if ((g.sub_connection_max_mw || 0) > 0) host.appendChild(H.row('Per-player cap', H.fmtWatts(g.sub_connection_max_mw)));
        host.appendChild(H.row('Reactor fuel', H.fmtWatts(g.reactor_fuel_mw || 0) + ' · ' + Math.round((g.reactor_commission || 0) * 100) + '% commission'));
        host.appendChild(H.row('Headroom', '~' + H.fmtInt(g.supportable_more || 0) + ' more players', (g.supportable_more || 0) > 0 ? 'icon-success' : 'icon-alert'));
        /* Which reactor the guild draws from is a GUILD-ADMIN change and the
         * one lever on this card that is not a read. It is not undoable by
         * looking at it, so it names the reactor and the guild before it goes. */
        var slot = H.el('div', 'tm-ticket-slot');
        host.appendChild(doorRow([
          { label: 'Allocations', onClick: function () { add('allocations', {}); } },
          { label: 'Reactor fuel', onClick: function () { add('fuel', {}); } },
          { label: 'Substations', onClick: function () { add('substations', {}); } },
          { label: 'Primary reactor', onClick: function () {
            slot.innerHTML = '';
            slot.appendChild(ticket({
              cta: 'Set primary reactor', danger: true,
              fields: [{ key: 'reactor_id', label: 'Reactor', placeholder: '3-…' }],
              confirm: function (v) {
                if (!v.reactor_id) return null;
                return { title: 'Set the guild\'s primary reactor?', cta: 'Set', rows: [
                  ['Reactor', String(v.reactor_id)],
                  ['Guild', String(g.guild_id || d.guild_id || '—')],
                  ['Effect', 'every member draws from it'],
                ] };
              },
              submit: function (v) {
                if (!v.reactor_id) return Promise.reject('reactor required');
                return invoke('mcp_action', { action: 'update_primary_reactor', args: { reactor_id: v.reactor_id } })
                  .then(function (msg) { Board.stamp && Board.stamp(String(msg).split('\n')[0]); });
              },
              done: function () { T.refresh(ctx.id, true); },
            }));
          } },
        ]));
        host.appendChild(slot);
      }).catch(function (e) { fail(host, 'energy', e); });
    },
  });
  T.register('fuel', {
    label: 'Reactor fuel', defaultWidth: 1, describe: function () { return 'Reactor fuel'; }, cadenceMs: 60000,
    render: function (host, p, ctx) {
      return invoke('mcp_infusions').then(function (d) {
        host.innerHTML = '';
        if (d && d._err) { host.appendChild(H.stateBlock('error', 'infusions unavailable: ' + d._err)); return; }
        var t = (d && d.totals) || {};
        host.appendChild(tiles([
          ['staked', H.fmtAlpha(t.fuel_ualpha || 0), 'sui-icon-alpha-matter', 'ok'],
          ['capacity made', H.fmtWatts(t.capacity_mw || 0), 'sui-icon-energy', 'ok'],
          ['commission', H.fmtWatts(t.commission_mw || 0), null, 'muted'],
        ]));
        host.appendChild(tiles([
          ['defusing', H.fmtAlpha(t.defusing_ualpha || 0), null, (t.defusing_ualpha || 0) > 0 ? 'live' : 'muted'],
          ['earning nothing', H.fmtAlpha(t.dead_fuel_ualpha || 0), null, (t.dead_fuel_ualpha || 0) > 0 ? 'bad' : 'muted'],
          ['reactors', H.fmtInt(((d && d.reactors) || []).length)],
        ]));
        var ai = d && d.auto_infuse;
        host.appendChild(H.row('Auto infuse', ai && ai.enabled ? 'ON · keeps ' + H.fmtInt(ai.keep_grams) + 'g · every ' + H.duration(ai.interval_secs) : 'off', ai && ai.enabled ? 'icon-success' : 'icon-blocked'));
        var pend = ((d && d.pending) || []).length, migs = ((d && d.migrations) || []).length;
        if (pend || migs) host.appendChild(H.alertLine(pend + ' in flight · ' + migs + ' migrating', 'icon-in-progress'));

        // Staking alpha into a reactor is how a guild makes power, and this
        // card named dead fuel for months without offering to move it.
        var mine = (d.infusions || []).filter(function (r) { return (r.fuel_ualpha || 0) > 0; });
        var reactorOpts = ((d.reactors) || []).map(function (r) {
          return { value: r.id, label: r.id + (r.moniker ? ' · ' + r.moniker : '') + ' · ' + Math.round((r.commission || 0) * 100) + '%' };
        });
        var mineOpts = mine.map(function (r) {
          return { value: r.destination_id, label: (r.destination_label || r.destination_id) + ' · ' + H.fmtAlpha(r.fuel_ualpha) };
        });
        var addressOf = function (dest) {
          var row = mine.filter(function (r) { return r.destination_id === dest; })[0];
          return (row && row.address) || d.address;
        };
        if (!reactorOpts.length && !mineOpts.length) return;
        host.appendChild(ticket({
          cta: 'Sign',
          fields: function (v) {
            var op = v.op || 'infuse';
            var f = [{ key: 'op', label: 'Ticket', kind: 'choice', value: op, options: [
              { value: 'infuse', label: 'Infuse alpha' },
              { value: 'defuse', label: 'Defuse alpha' },
              { value: 'migrate', label: 'Migrate alpha' },
            ] }];
            var opts = op === 'infuse' ? reactorOpts : (mineOpts.length ? mineOpts : reactorOpts);
            f.push({ key: 'dest', label: op === 'migrate' ? 'From reactor' : 'Reactor', kind: 'choice', value: v.dest, options: opts });
            if (op === 'migrate') f.push({ key: 'target', label: 'To reactor', kind: 'choice', value: v.target, options: reactorOpts });
            f.push({ key: 'amount', label: 'Alpha (ualpha)', value: v.amount, placeholder: '1000000' });
            return f;
          },
          preview: function (v) {
            var amt = Math.round(Number(v.amount));
            if (!v.dest || !isFinite(amt) || amt <= 0) return null;
            if (v.op === 'migrate' && !v.target) return null;
            return invoke('mcp_infusion_preview', {
              op: v.op || 'infuse', address: addressOf(v.dest), destinationId: v.dest,
              targetId: v.op === 'migrate' ? v.target : null, amountUalpha: amt,
            });
          },
          facts: function (p) {
            var f = p.facts || {};
            if ((p.op || '') === 'migrate') return [['net capacity', H.fmtWatts(f.net_mw || 0), null, (f.net_mw || 0) < 0 ? 'bad' : 'ok']];
            if ((p.op || '') === 'defuse') return [
              ['capacity lost', H.fmtWatts(f.capacity_lost_mw || 0), 'sui-icon-energy', 'bad'],
              ['back in', H.duration(f.cooldown_secs || 0), null, 'muted'],
            ];
            return [
              ['net capacity', H.fmtWatts(f.net_mw || 0), 'sui-icon-energy', (f.net_mw || 0) < 0 ? 'bad' : 'ok'],
              ['commission', H.fmtWatts(f.commission_mw || 0), null, 'muted'],
              ['alpha after', H.fmtAlpha(f.balance_after_ualpha || 0), 'sui-icon-alpha-matter'],
            ];
          },
          confirm: function (v) {
            var word = v.op === 'defuse' ? 'Remove this alpha from the reactor?' : v.op === 'migrate' ? 'Move this alpha between reactors?' : 'Stake this alpha into the reactor?';
            var rows = [['Alpha', H.fmtAlpha(Number(v.amount) || 0)], ['Reactor', v.dest]];
            if (v.op === 'migrate') rows.push(['To', v.target]);
            return { title: word, rows: rows, cta: v.op === 'defuse' ? 'Defuse' : v.op === 'migrate' ? 'Migrate' : 'Infuse' };
          },
          submit: function (v) {
            var amt = Math.round(Number(v.amount));
            var addr = addressOf(v.dest);
            if (v.op === 'defuse') return invoke('mcp_infusion_defuse', { address: addr, reactorId: v.dest, amountUalpha: amt });
            if (v.op === 'migrate') return invoke('mcp_infusion_migrate', { address: addr, fromReactorId: v.dest, toReactorId: v.target, amountUalpha: amt });
            return invoke('mcp_infusion_infuse', { address: addr, reactorId: v.dest, amountUalpha: amt });
          },
          done: function () { T.refresh(ctx.id, true); },
        }));
      }).catch(function (e) { fail(host, 'infusions', e); });
    },
  });

  T.register('allocations', {
    label: 'Allocations', describe: function () { return 'Allocations'; }, cadenceMs: 30000,
    render: function (host, p, ctx) {
      return invoke('mcp_allocations').then(function (d) {
        host.innerHTML = '';
        if (d && d._err) { host.appendChild(H.stateBlock('error', 'allocations unavailable: ' + d._err)); return; }
        var b = (d && d.budget) || {}, rows = (d && d.allocations) || [];
        host.appendChild(tiles([
          ['allocatable', H.fmtWatts(b.allocatable_mw || 0), 'sui-icon-energy'],
          ['available', H.fmtWatts(b.available_mw || 0), null, (b.available_mw || 0) <= 0 ? 'bad' : 'ok'],
          ['allocations', H.fmtInt(rows.length)],
        ]));
        // Routing power is the point of the card; it used to only describe it.
        var openTicket = function (seed) {
          var slot = host.querySelector('.tm-ticket-slot');
          if (!slot) return;
          slot.innerHTML = '';
          slot.appendChild(seed);
        };
        var table = H.resultTable();
        rows.forEach(function (a) {
          table.appendChild(window.StructsCards.row({
            kind: 'allocation', emblem: window.StructsCards.emblem.glyph(a.locked ? 'icon-key' : 'sui-icon-energy', 'sm', a.locked ? 'hint' : 'secondary'),
            title: (a.type || 'allocation') + ' → ' + (a.destination_id || '?'), id: a.id,
            sub: a.source_object_id ? 'from ' + a.source_object_id : null, attn: a.locked ? 'locked' : null,
            readings: [{ value: H.fmtWatts(a.power_mw || 0), icon: 'sui-icon-energy', title: 'Power allocated' }],
          }, {
            doors: a.locked ? [] : [{ icon: 'icon-edit', title: 'Set the power on this allocation', onClick: function () {
              openTicket(ticket({
                cta: 'Set power',
                fields: [{ key: 'mw', label: 'Power (mW)', value: String(Math.round(a.power_mw || 0)), placeholder: '0' }],
                preview: function (v) {
                  var mw = Math.round(Number(v.mw));
                  if (!isFinite(mw) || mw < 0) return null;
                  return invoke('mcp_allocation_preview', { allocationId: a.id, powerMw: mw });
                },
                facts: function (pv) {
                  return [
                    [(pv.delta_mw || 0) >= 0 ? 'adds to load' : 'frees load', H.fmtWatts(Math.abs(pv.delta_mw || 0)), 'sui-icon-energy', (pv.delta_mw || 0) >= 0 ? null : 'ok'],
                    ['headroom after', H.fmtWatts(pv.projected_headroom_mw || 0), null, (pv.projected_headroom_mw || 0) < 0 ? 'bad' : 'ok'],
                  ];
                },
                confirm: function (v) {
                  return { title: 'Set allocation power?', cta: 'Apply', rows: [['From', H.fmtWatts(a.power_mw || 0)], ['To', H.fmtWatts(Number(v.mw) || 0)]] };
                },
                submit: function (v) { return invoke('mcp_allocation_set_power', { allocationId: a.id, powerMw: Math.round(Number(v.mw)) }); },
                done: function () { T.refresh(ctx.id, true); },
              }));
            } }],
          }));
        });
        if (rows.length) host.appendChild(table);
        else host.appendChild(H.stateBlock('info', 'No allocations.'));
        host.appendChild(doorRow([{ label: 'New allocation', primary: true, onClick: function () {
          openTicket(ticket({
            cta: 'Create',
            fields: [
              { key: 'source', label: 'From object', value: d.player_id || '', placeholder: '1-194' },
              { key: 'type', label: 'Type', kind: 'choice', options: [{ value: 'dynamic', label: 'Dynamic' }, { value: 'static', label: 'Static' }] },
              { key: 'mw', label: 'Power (mW)', placeholder: '0' },
            ],
            confirm: function (v) { return { title: 'Create this allocation?', cta: 'Create', rows: [['From', v.source], ['Type', v.type], ['Power', H.fmtWatts(Number(v.mw) || 0)]] }; },
            submit: function (v) { return invoke('mcp_allocation_create', { sourceObjectId: v.source, allocationType: v.type, powerMw: Math.round(Number(v.mw)) }); },
            done: function () { T.refresh(ctx.id, true); },
          }));
        } }]));
        host.appendChild(H.el('div', 'tm-ticket-slot'));
      }).catch(function (e) { fail(host, 'allocations', e); });
    },
  });

  // ── Roster (mcp_roster / mcp_mass_action) ────────────────────────────────
  var ROLE_OPTS = [{ value: '', label: 'every role' }, { value: 'primary', label: 'primary' }, { value: 'productive', label: 'productive' }, { value: 'raider', label: 'raider' }, { value: 'bait', label: 'bait' }];
  var SORT_OPTS = [{ value: 'alpha', label: 'by Alpha' }, { value: 'ore', label: 'by ore' }, { value: 'charge', label: 'by charge' }, { value: 'stale', label: 'stalest read' }];
  // "Armada", not "Fleet": a FLEET is a thing in the game — a 9-… object that
  // sits at a planet and carries structs — and this card is the roster of the
  // players we run. Naming it Fleet made the word mean two things.
  T.register('armada', {
    label: 'Armada', defaultWidth: 2,
    describe: function (p) { return 'Armada' + (p.role ? ' · ' + p.role : '') + (p.sort ? ' · ' + p.sort : ''); },
    params: [{ key: 'role', label: 'Role', kind: 'choice', options: ROLE_OPTS }, { key: 'sort', label: 'Order', kind: 'choice', options: SORT_OPTS }],
    cadenceMs: 30000,
    render: function (host, p, ctx) {
      return invoke('mcp_roster', { refreshIfOlderMs: 120000 }).then(function (snap) {
        host.innerHTML = '';
        var rows = ((snap && snap.rows) || []).filter(function (r) { return !p.role || r.role === p.role; });
        var key = p.sort || 'alpha';
        rows.sort(function (a, b) {
          if (key === 'stale') return (a.fetched_at_ms || 0) - (b.fetched_at_ms || 0);
          if (key === 'charge') return (b.charge || 0) - (a.charge || 0);
          if (key === 'ore') return (b.ore || 0) - (a.ore || 0);
          return (b.alpha_ualpha || 0) - (a.alpha_ualpha || 0);
        });
        var total = rows.reduce(function (s, r) { return s + (r.alpha_ualpha || 0); }, 0);
        var ore = rows.reduce(function (s, r) { return s + (r.ore || 0); }, 0);
        host.appendChild(tiles([
          ['players', H.fmtInt(rows.length)],
          ['alpha', H.fmtAlpha(total), 'sui-icon-alpha-matter'],
          ['ore', H.fmtOre(ore), 'sui-icon-alpha-ore'],
          ['roster age', snap && snap.refreshed_at_ms ? H.ago(snap.refreshed_at_ms) : '—', null, 'muted'],
        ]));
        // Sweep: the first click is a dry run that prices the click; the
        // second click executes exactly what the first one said.
        // Creating a virtual player lived only in the agent's tool surface;
        // the Armada page names and styles the roster but cannot add to it.
        var slot = H.el('div', 'tm-ticket-slot');
        var newPlayer = function () {
          slot.innerHTML = '';
          slot.appendChild(ticket({
            cta: 'Create',
            fields: [
              { key: 'name', label: 'Name', placeholder: 'named from its index if blank' },
              { key: 'role', label: 'Role', kind: 'choice', options: ROLE_OPTS.filter(function (o) { return o.value; }) },
              { key: 'index', label: 'HD index', placeholder: 'next free' },
            ],
            confirm: function (v) {
              return { title: 'Create a virtual player?', cta: 'Create', rows: [
                ['Name', v.name || 'from its HD index'],
                ['Role', v.role || 'productive'],
                ['Index', v.index || 'next free'],
              ] };
            },
            submit: function (v) {
              var args = { command: 'create', role: v.role || null };
              if (v.name) args.name = v.name;
              if (v.index) args.index = Math.max(1, Number(v.index) || 0);
              return invoke('mcp_players', args);
            },
            done: function () { invoke('mcp_roster_refresh', {}).catch(function () {}); T.refresh(ctx.id, true); },
          }));
        };
        var sweep = { plan: null };
        host.appendChild(slot);
        host.appendChild(doorRow([
          { label: 'New player', onClick: newPlayer },
          { label: 'Sweep Alpha', primary: true, onClick: function (a) {
            if (!sweep.plan) {
              invoke('mcp_mass_action', { request: { action: 'sweep_alpha', mode: 'dry_run' } }).then(function (r) {
                var n = (r && r.entries || []).length;
                if (!n) { a.textContent = 'Nothing to sweep'; return; }
                a.textContent = 'Confirm sweep of ' + n + ' ~' + H.fmtAlpha(Number(r.total_alpha || 0) * 1e6);
                sweep.plan = r;
              }).catch(function (e) { a.textContent = 'Sweep: ' + e; });
            } else {
              var reviewed = sweep.plan; sweep.plan = null;
              invoke('mcp_mass_action', { request: { action: 'sweep_alpha', mode: 'execute', plan: reviewed.entries, args: { to_owner_id: reviewed.to_owner_id } } }).then(function () { a.textContent = 'Sweeping…'; }).catch(function (e) { a.textContent = 'Sweep: ' + e; });
            }
          } },
          { label: 'Refresh roster', onClick: function (a) { invoke('mcp_roster_refresh').then(function () { a.textContent = 'Sweeping roster…'; }); } },
        ]));
        if (!rows.length) { host.appendChild(H.stateBlock('info', 'No roster yet.')); return; }
        var table = H.resultTable();
        rows.slice(0, 30).forEach(function (r) {
          var stale = r.err || (Date.now() - (r.fetched_at_ms || 0) > 2 * 3600 * 1000);
          /* A player with no planet has never explored, and until it does it
           * is an empty guild membership: no planet, no fleet, no command
           * ship, and every other verb refuses. Creating one from this card
           * left exactly that state with nothing here to finish it. */
          var unstarted = !r.planet_id;
          table.appendChild(PC().row({
            id: r.player_id, name: r.name || r.player_id, pfp: r.pfp_attrs, sub: r.role || null, err: !!r.err,
            attn: r.err ? 'read failed' : unstarted ? 'never explored' : (stale ? 'read ' + H.ago(r.fetched_at_ms) + ' ago' : null),
            readings: [
              { value: H.fmtAlpha(r.alpha_ualpha || 0), icon: 'sui-icon-alpha-matter', title: 'Alpha' },
              { value: H.fmtOre(r.ore || 0), icon: 'sui-icon-alpha-ore', title: 'Ore' },
              { value: r.charge == null ? '—' : String(r.charge) + '/8', icon: 'sui-icon-value', title: 'Charge' },
            ],
          }, { actions: (Board.watchActions ? Board.watchActions(r) : []).concat([
            { icon: 'icon-member', title: 'Watch this player', onClick: function () { add('player', { id: r.player_id }); } },
          ]).concat(unstarted ? [{ icon: 'icon-beacon', title: 'Explore — give ' + (r.name || r.player_id) + ' a planet and a fleet', onClick: function () {
            var body = H.el('div');
            body.appendChild(H.fact ? H.fact('Player', r.player_id) : H.row('Player', r.player_id));
            body.appendChild(H.fact ? H.fact('Gets', 'a planet, a fleet and a command ship') : H.row('Gets', 'a planet, a fleet and a command ship'));
            H.confirmModal('Explore for ' + (r.name || r.player_id) + '?', body, 'Explore', function () {
              invoke('terminal_player_explore', { player: r.player_id })
                .then(function (msg) { Board.stamp && Board.stamp(String(msg).split('\n')[0]); T.refresh(ctx.id, true); })
                .catch(function (e) { Board.stamp && Board.stamp('explore: ' + e); });
            });
          } }] : []) }));
        });
        host.appendChild(table);
      }).catch(function (e) { fail(host, 'roster', e); });
    },
  });

  // ── Raids (mcp_raids) ────────────────────────────────────────────────────
  T.register('raids', {
    label: 'Raids',
    describe: function (p) { return 'Raids' + (p.scope ? ' · ' + p.scope : ''); },
    params: [{ key: 'scope', label: 'Show', kind: 'choice', options: [{ value: '', label: 'all tracked' }, { value: 'live', label: 'live now' }, { value: 'ours', label: 'involving us' }, { value: 'incoming', label: 'active against our accounts' }, { value: 'outgoing', label: 'active by our accounts' }] }],
    cadenceMs: 10000,
    render: function (host, p) {
      return invoke('mcp_raids').then(function (d) {
        host.innerHTML = '';
        var all = (d && d.raids) || [];
        host.appendChild(tiles([
          ['live now', H.fmtInt(d.live || 0), 'icon-raid', d.live ? 'live' : 'muted'],
          ['involving us', H.fmtInt(d.ours || 0), null, d.ours ? 'bad' : 'muted'],
          ['tracked', H.fmtInt(all.length)],
        ]));
        var rows = all.filter(function (r) {
          if (p.scope === 'live') return r.live;
          if (p.scope === 'incoming' || p.scope === 'outgoing') {
            return r.live && !r.stale && !['attackerDefeated','attackerRetreated','raidSuccessful','demilitarized'].includes(r.status)
              && (r.our_side === 'both' || r.our_side === (p.scope === 'incoming' ? 'defender' : 'attacker'));
          }
          if (p.scope === 'ours') return r.our_side && r.our_side !== 'none';
          return true;
        });
        if (!rows.length) { host.appendChild(H.stateBlock('info', 'No raids to show.')); return; }
        if (rows.length > 25) cap(host, 'showing 25 of ' + rows.length);
        var table = H.resultTable();
        rows.slice(0, 25).forEach(function (r) {
          // Live rows carry the shield inputs; the readout is the game's own.
          var sh = r.shield && window.ShieldReadout
            ? window.ShieldReadout.readout(r.shield.defenses_secure, r.status, r.shield.planetary_shield, r.shield.block_start_raid, d.height)
            : null;
          table.appendChild(window.StructsCards.raid.row({
            planetId: r.planet_id, live: !!r.live, status: human(r.status), since: H.ago(r.updated_ms), stale: !!r.stale,
            shield: sh && sh.state ? sh.text : null, shieldState: sh && sh.state, shieldWarning: !!(sh && sh.warning),
            ore: H.fmtOre(r.seized_ore || 0), oreLabel: 'Ore seized',
            attacker: r.attacker ? { id: r.attacker } : null, defender: r.defender ? { id: r.defender } : null,
          }, {
            onClick: function () { add('planet', { id: r.planet_id }); },
            onEmblem: function () { add('map', { id: r.planet_id }); },
            doors: [
              { icon: 'icon-raid', title: 'Watch this raid in its own window', onClick: function () {
                invoke('mcp_raid_view_open', { planetId: r.planet_id }).catch(function (e) { Board.stamp && Board.stamp('Map: ' + e); });
              } },
              { icon: 'icon-combat-log', title: 'Battle log', onClick: function () { add('log', { id: r.planet_id }); } },
              // Mid-raid, the question is where to shoot from — and the four
              // minutes it takes to answer by hand are the whole window.
              { icon: 'icon-range', title: 'Scout both sides — where can we shoot from?', onClick: function () { add('scout', { id: r.planet_id }); } },
            ],
          }));
        });
        host.appendChild(table);
      }).catch(function (e) { fail(host, 'raids', e); });
    },
  });

  // ── War (mcp_war_bundle / mcp_config_set) ────────────────────────────────
  function warSet(payload, ctx) {
    return invoke('mcp_config_set', { domain: 'combat_lists', payload: payload }).then(function () { T.refresh(ctx.id, true); }).catch(function (e) { Board.stamp && Board.stamp('war: ' + e); });
  }
  function loopToggle(which, cfg, ctx) {
    var next = Object.assign({}, cfg, { enabled: !cfg.enabled });
    return invoke('mcp_config_set', { domain: 'loop', payload: { loop: which, config: next } }).then(function () { T.refresh(ctx.id, true); }).catch(function (e) { Board.stamp && Board.stamp('loop: ' + e); });
  }
  var AUTONOMY_OPTS = [{ value: 'advise', label: 'advise' }, { value: 'auto', label: 'auto' }];
  var POSTURE_OPTS = [{ value: 'cautious', label: 'cautious' }, { value: 'opportunist', label: 'opportunist' }, { value: 'aggressive', label: 'aggressive' }];
  T.register('posture', {
    label: 'War posture', describe: function () { return 'War posture'; }, cadenceMs: 15000,
    render: function (host, p, ctx) {
      return invoke('mcp_war_bundle').then(function (d) {
        host.innerHTML = '';
        var resp = d.response || {}, raid = d.raid || {}, sb = d.shot_budget || {};
        // The two loops as loop cards (structs-cards.js): the game's own
        // switch is the control, the badge the state, the hold reason a mark.
        var grid = H.el('div', 'pc-grid');
        grid.appendChild(window.StructsCards.loop.card({
          key: 'response', name: 'Auto response', on: !!resp.enabled, cadence: 'event', icon: 'icon-counter', dryRun: !!resp.dry_run,
          figures: [{ value: String(resp.autonomy || '?'), icon: 'sui-icon-md icon-computer', title: 'Autonomy' },
                    { value: H.fmtInt(sb.used || 0) + ' / ' + H.fmtInt(sb.cap || 0), icon: 'sui-icon-md icon-dmg', title: 'Shots this window' }],
          holding: resp.enabled && resp.blocked_reason ? String(resp.blocked_reason) : null,
        }, { onToggle: function () { loopToggle('response', resp, ctx); } }));
        grid.appendChild(window.StructsCards.loop.card({
          key: 'raid', name: 'Auto raid', on: !!raid.enabled, cadence: raid.scan_interval_secs ? raid.scan_interval_secs + 's' : null, icon: 'icon-raid', dryRun: !!raid.dry_run,
          figures: [{ value: String(raid.autonomy || '?'), icon: 'sui-icon-md icon-computer', title: 'Autonomy' },
                    { value: String(raid.posture || '?'), icon: 'sui-icon-md icon-range', title: 'Posture' }],
          holding: raid.enabled && raid.blocked_reason ? String(raid.blocked_reason) : null,
        }, { onToggle: function () { loopToggle('raid', raid, ctx); } }));
        host.appendChild(grid);
        // Autonomy and posture decide what the loops are ALLOWED to do, and
        // changing them used to mean leaving for a settings page.
        var pick = function (label, value, options, apply) {
          var sel = H.selectBox(String(value || options[0].value), options, function () {
            invoke('mcp_config_set', { domain: 'loop', payload: apply(readControl(sel)) })
              .then(function () { T.refresh(ctx.id, true); })
              .catch(function (e) { Board.stamp && Board.stamp('loop: ' + e); });
          });
          return H.field(label, sel);
        };
        var strip = H.el('div', 'tm-config tm-posture-config');
        strip.appendChild(pick('Response autonomy', resp.autonomy, AUTONOMY_OPTS, function (v) {
          return { loop: 'response', config: Object.assign({}, resp, { autonomy: v }) };
        }));
        strip.appendChild(pick('Raid autonomy', raid.autonomy, AUTONOMY_OPTS, function (v) {
          return { loop: 'raid', config: Object.assign({}, raid, { autonomy: v }) };
        }));
        strip.appendChild(pick('Raid posture', raid.posture, POSTURE_OPTS, function (v) {
          // A posture rewrites the gates under it (same contract as the War
          // page): tell the backend to apply it rather than round-trip stale
          // gate values.
          return { loop: 'raid', config: Object.assign({}, raid, { posture: v }), apply_posture: true };
        }));
        host.appendChild(strip);
      }).catch(function (e) { fail(host, 'war', e); });
    },
  });
  T.register('targets', {
    label: 'Target board', defaultWidth: 2,
    describe: function (p) { return 'Target board' + (p.sort ? ' · ' + p.sort : ''); },
    params: [{ key: 'sort', label: 'Order', kind: 'choice', options: [
      { value: 'score', label: 'by score' }, { value: 'ore', label: 'by ore' }, { value: 'shield', label: 'weakest shield' }, { value: 'raid_minutes', label: 'quickest proof' },
    ] }],
    cadenceMs: 30000,
    render: function (host, p, ctx) {
      return invoke('mcp_war_bundle').then(function (d) {
        host.innerHTML = '';
        var raid = d.raid || {}, targets = d.targets || [];
        var key = p.sort || 'score';
        targets = targets.slice().sort(function (a, b) {
          if (key === 'shield' || key === 'raid_minutes') return (Number(a[key]) || 0) - (Number(b[key]) || 0);
          return (Number(b[key === 'ore' ? 'stored_ore' : key]) || 0) - (Number(a[key === 'ore' ? 'stored_ore' : key]) || 0);
        });
        var go = targets.filter(function (t) { return !t.blocked_by; }).length;
        cap(host, targets.length + ' scored · ' + go + ' GO' + (targets.length > 20 ? ' · showing 20' : '') + (raid.enabled ? '' : ' · raiding is off'));
        if (!targets.length) { host.appendChild(H.stateBlock('info', 'No targets scored yet.')); return; }
        // Catalogue rows (structs-cards.js): GO/NO-GO as the badge and the
        // stripe, the reason on the id line, the planet as a chip, four
        // readings, and the three verbs as doors — grudge and veto write
        // combat_lists, the same path the WAR page uses.
        var C = window.StructsCards;
        var table = H.resultTable();
        targets.slice(0, 20).forEach(function (t) {
          var ok = !t.blocked_by;
          var thin = (t.stored_ore || 0) < (raid.min_ore || 0);
          table.appendChild(C.row({
            kind: 'target', emblem: C.emblem.glyph(ok ? 'icon-raid' : 'icon-blocked', 'sm', ok ? 'enemy' : 'hint'),
            title: t.name || t.player_id, id: t.player_id, sub: ok ? (t.vulnerability_reason || null) : null,
            attn: ok ? null : t.blocked_by, state: ok ? 'bad' : null,
            badge: ok ? { text: 'GO', mod: 'destructive' } : { text: 'NO-GO', mod: 'default' },
            chips: t.planet_id ? [C.planet.chip({ id: t.planet_id }, { onClick: function () { add('planet', { id: t.planet_id }); } })] : null,
            readings: [
              { value: H.fmtOre(t.stored_ore || 0), icon: 'sui-icon-alpha-ore', title: thin ? 'Stored ore · under the raid minimum' : 'Stored ore', cls: thin ? 'sc-bad-text' : null },
              { value: String(t.planetary_shield || 0) + ' · ~' + Math.round(t.raid_minutes || 0) + 'm', icon: 'sui-icon-md icon-planetary-shield', title: 'Shield · time to prove a raid' },
              { value: t.defenders_on_cmd == null ? '—' : String(t.defenders_on_cmd), icon: 'sui-icon-md icon-defend', title: 'Defenders on the command ship' },
              { value: String(Math.round(t.score || 0)), icon: 'sui-icon-md icon-range', title: 'Target score', cls: ok ? 'sc-ok' : null },
            ],
          }, {
            onClick: t.planet_id ? function () { add('planet', { id: t.planet_id }); } : null,
            doors: [
              // The board scores a target and then could only ever describe
              // it: the verb lives in `mcp_action`, the same one the agent
              // calls, with the same home guard and approval surface.
              ok ? { icon: 'icon-raid', title: 'Raid ' + t.planet_id, destructive: true, onClick: function () {
                var body = H.el('div');
                body.appendChild(H.fact ? H.fact('Planet', String(t.planet_id)) : H.row('Planet', String(t.planet_id)));
                body.appendChild(H.fact ? H.fact('Holder', String(t.name || t.player_id)) : H.row('Holder', String(t.name || t.player_id)));
                body.appendChild(H.fact ? H.fact('Ore at stake', H.fmtOre(t.stored_ore || 0)) : H.row('Ore at stake', H.fmtOre(t.stored_ore || 0)));
                body.appendChild(H.fact ? H.fact('Shield · proof', (t.planetary_shield || 0) + ' · ~' + Math.round(t.raid_minutes || 0) + 'm') : H.row('Shield', String(t.planetary_shield || 0)));
                H.confirmModal('Raid this planet? It seizes their ore and provokes their defence.', body, 'Raid', function () {
                  invoke('mcp_action', { action: 'raid', args: { target_id: t.planet_id } })
                    .then(function (msg) { Board.stamp && Board.stamp(String(msg).split('\n')[0]); T.refresh(ctx.id, true); })
                    .catch(function (e) { Board.stamp && Board.stamp('raid: ' + e); });
                });
              } } : null,
              /* Scout BEFORE you raid. The board scores a target on ore,
               * shield and defender count; none of that says which ambit you
               * can shoot from, which is what decides whether the raid costs
               * you hulls. One door between the two. */
              { icon: 'icon-range', title: 'Scout ' + t.planet_id + ' — where can we shoot from?', onClick: function () { add('scout', { id: t.planet_id }); } },
              { icon: 'icon-planet', title: 'Open planet ' + t.planet_id, onClick: function () { add('planet', { id: t.planet_id }); } },
              { icon: 'icon-attention', title: 'Set ' + t.player_id + ' as a Rival', onClick: function () { warSet({ action: 'add', kind: 'grudge', id: t.player_id, label: t.name, guild_id: t.guild_id, weight: 1.5 }, ctx); } },
              { icon: 'icon-blocked', title: 'Set ' + t.player_id + ' Protected', destructive: true, onClick: function () { warSet({ action: 'add', kind: 'protected', id: t.player_id }, ctx); } },
            ].filter(Boolean),
          }));
        });
        host.appendChild(table);
      }).catch(function (e) { fail(host, 'war', e); });
    },
  });
  T.register('grudges', {
    label: 'Rivals', describe: function () { return 'Rivals'; }, cadenceMs: 30000,
    render: function (host, p, ctx) {
      return invoke('mcp_war_bundle').then(function (d) {
        host.innerHTML = '';
        var grudges = ((d.lists || {}).grudges) || [];
        if (!grudges.length) { host.appendChild(H.stateBlock('info', 'No Rivals held.')); return; }
        var C = window.StructsCards;
        var table = H.resultTable();
        grudges.forEach(function (g) {
          table.appendChild(C.row({
            kind: 'grudge', emblem: C.emblem.glyph(g.muted ? 'icon-unknown' : 'icon-enemy-tile', 'sm', g.muted ? 'hint' : 'enemy'),
            title: g.label || g.player_id, id: g.player_id, sub: [g.guild_id ? 'guild ' + g.guild_id : null, g.source || null].filter(Boolean).join(' · ') || null,
            attn: g.muted ? 'muted' : (g.expired ? 'lapsed' : null), state: g.muted || g.expired ? null : 'bad',
            badge: { text: '×' + (Math.round((g.weight || 1) * 10) / 10), mod: g.muted ? 'default' : 'destructive' },
            readings: [
              { value: String(g.attacks || 0), icon: 'sui-icon-md icon-counter', title: 'Attacks on us' },
              { value: String(g.structs_lost || 0), icon: 'sui-icon-md icon-wreckage', title: 'Structs we lost to them' },
              { value: String(g.damage_taken || 0), icon: 'sui-icon-md icon-dmg', title: 'Damage taken' },
              { value: String(Math.round((g.heat || 0) * 100) / 100), icon: 'sui-icon-md icon-attention', title: 'Heat', cls: g.muted ? null : 'sc-bad-text' },
            ],
          }, {
            onClick: function () { add('player', { id: g.player_id }); },
            doors: [
              { icon: g.muted ? 'icon-okay' : 'icon-blocked', title: g.muted ? 'Unmute' : 'Mute — keep the record, stop acting on it', on: g.muted, onClick: function () { warSet({ action: g.muted ? 'unmute' : 'mute', kind: 'grudge', id: g.player_id }, ctx); } },
              { icon: 'icon-subtract', title: 'Forget this Rival', destructive: true, onClick: function () { warSet({ action: 'remove', kind: 'grudge', id: g.player_id }, ctx); } },
            ],
          }));
        });
        host.appendChild(table);
      }).catch(function (e) { fail(host, 'war', e); });
    },
  });
  T.register('vetoes', {
    label: 'Protected', describe: function () { return 'Protected'; }, cadenceMs: 60000,
    render: function (host, p, ctx) {
      return invoke('mcp_war_bundle').then(function (d) {
        host.innerHTML = '';
        var l = d.lists || {};
        var prot = l.protected_players || [], allies = l.allies || [], prio = l.priority_guilds || [];
        host.appendChild(tiles([['protected', H.fmtInt(prot.length)], ['ally guilds', H.fmtInt(allies.length)], ['priority guilds', H.fmtInt(prio.length)]]));
        var C = window.StructsCards;
        var table = H.resultTable();
        var line = function (icon, tone, title, id, kind, badge, open) {
          return C.row({
            kind: kind, emblem: C.emblem.glyph(icon, 'sm', tone), title: title, id: id, badge: badge || null,
          }, {
            onClick: open,
            doors: [{ icon: 'icon-subtract', title: 'Remove ' + id, destructive: true, onClick: function () { warSet({ action: 'remove', kind: kind, id: id }, ctx); } }],
          });
        };
        prot.forEach(function (pid) { table.appendChild(line('icon-blocked', 'warning', 'Protected player', pid, 'protected', null, function () { add('player', { id: pid }); })); });
        allies.forEach(function (gid) { table.appendChild(line('icon-guild', 'player', 'Ally guild', gid, 'ally', null, function () { add('guild', { id: gid }); })); });
        prio.forEach(function (g) { table.appendChild(line('icon-attention', 'enemy', 'Priority guild', g.guild_id, 'priority_guild', { text: '×' + g.weight, mod: 'destructive' }, function () { add('guild', { id: g.guild_id }); })); });
        if (prot.length || allies.length || prio.length) host.appendChild(table);
        // Adding a veto used to mean finding the player on the target board.
        host.appendChild(ticket({
          cta: 'Add',
          fields: [
            { key: 'kind', label: 'Protected', kind: 'choice', options: [
              { value: 'protected', label: 'a player' }, { value: 'ally', label: 'an ally guild' }, { value: 'priority_guild', label: 'a priority guild' },
            ] },
            { key: 'id', label: 'Id', placeholder: '1-248 or 0-1' },
          ],
          confirm: function (v) { return { title: 'Add to the Protected list?', cta: 'Add', rows: [['Kind', v.kind], ['Id', v.id]] }; },
          submit: function (v) { return warSet({ action: 'add', kind: v.kind, id: v.id }, ctx); },
          done: function () { T.refresh(ctx.id, true); },
        }));
        if (!prot.length && !allies.length && !prio.length) host.appendChild(H.stateBlock('info', 'No vetoes or priorities set.'));
      }).catch(function (e) { fail(host, 'war', e); });
    },
  });
  T.register('incidents', {
    label: 'Incidents', defaultWidth: 2, describe: function () { return 'Incidents'; }, cadenceMs: 30000,
    render: function (host) {
      return invoke('mcp_war_bundle').then(function (d) {
        host.innerHTML = '';
        var inc = d.incidents || [];
        if (!inc.length) { host.appendChild(H.stateBlock('info', 'No incidents recorded.')); return; }
        var table = H.resultTable();
        var clock = function (ms) { var d = new Date(Number(ms) || 0); return isNaN(d.getTime()) ? '?' : ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); };
        inc.slice(0, 20).forEach(function (i) {
          table.appendChild(window.StructsCards.incident.row({
            at: clock(i.at_ms), planetId: i.planet_id, mode: i.mode || 'incident', fired: i.shots_fired || 0, planned: i.shots_planned || 0,
            attacker: i.attacker_player ? { id: i.attacker_player } : null,
            damage: Math.round((i.projected_damage || 0) * 10) / 10, fireTarget: i.fire_target || null, note: i.note || null,
            advised: !(i.shots_fired > 0) && /advis/i.test(String(i.mode || '') + ' ' + String(i.note || '')),
          }, {
            onClick: function () { add('planet', { id: i.planet_id }); },
            doors: [{ icon: 'icon-combat-log', title: 'Battle log', onClick: function () { add('log', { id: i.planet_id }); } }],
          }));
        });
        host.appendChild(table);
      }).catch(function (e) { fail(host, 'war', e); });
    },
  });

  // ── Wallet (mcp_inventory) ───────────────────────────────────────────────
  // Retained coins → the player's vault: previewed, confirmed, then signed.
  function collectRetained(player, ctx) {
    invoke('mcp_collect_retained_preview', { player: player }).then(function (pv) {
      if (!pv || pv.ok === false) { Board.stamp && Board.stamp('move to vault: ' + ((pv && pv.problems) || []).join('; ')); return; }
      var body = H.el('div');
      (pv.coins || []).forEach(function (c) {
        body.appendChild(H.fact(H.denomName(c.denom), H.denomQty(Number(c.amount), c.denom)));
      });
      body.appendChild(H.fact('To', 'your vault'));
      H.confirmModal('Move to vault?', body, 'Move', function () {
        invoke('mcp_collect_retained', { player: player })
          .then(function () { Board.stamp && Board.stamp('moved into the vault'); T.refresh(ctx.id, true); })
          .catch(function (e) { Board.stamp && Board.stamp('move to vault: ' + e); });
      });
    }).catch(function (e) { Board.stamp && Board.stamp('move to vault: ' + e); });
  }
  T.register('wallet', {
    label: 'Wallet', describe: function (p) { return 'Wallet · ' + (p.id || 'primary'); },
    params: [{ key: 'id', label: 'Player', kind: 'id', kinds: [1], placeholder: 'primary' }],
    cadenceMs: 30000,
    render: function (host, p, ctx) {
      return invoke('mcp_inventory', { player: p.id || 'primary' }).then(function (d) {
        host.innerHTML = '';
        var who = (d && d.player) || {};
        // The inventory answers for whoever it could read, so its name is
        // only this card's name when its id is this card's id.
        if (p.id) T.retitlePlayer(ctx, 'Wallet · ', p.id, who.player_id === p.id ? who.name : null);
        cap(host, (who.name || who.player_id || 'primary') + (who.player_id ? ' · ' + who.player_id : ''));
        var assets = (d && d.assets) || [];
        if (!assets.length) { host.appendChild(H.stateBlock('info', 'No balances read yet.')); return; }
        var table = H.resultTable();
        assets.forEach(function (a) {
          var kind = a.denom === 'ualpha' ? 'alpha' : a.denom === 'ore' ? 'ore' : (/^uguild\./.test(String(a.denom)) ? 'guild' : 'other');
          var qty = kind === 'alpha' ? H.fmtAlpha(a.amount_p != null ? a.amount_p : a.amount) : (kind === 'ore' ? H.fmtOre(a.amount) : H.fmtNum(a.amount));
          // v0.22: coins still at the signing key, not in the vault. They
          // cannot be spent from here; the one thing to do is move them in.
          if (a.retained) {
            table.appendChild(window.StructsCards.asset.row({
              denom: a.denom, name: (a.display_name || a.denom) + ' (retained)', tag: a.guild_tag || null, kind: kind, amount: qty, sendable: false,
            }, { doors: [{ icon: 'icon-transfers', title: 'Move to vault', onClick: function () { collectRetained(p.id || 'primary', ctx); } }] }));
            return;
          }
          table.appendChild(window.StructsCards.asset.row({
            denom: a.denom, name: a.display_name || a.denom, tag: a.guild_tag || null, kind: kind, amount: qty, sendable: a.sendable !== false,
          }, { doors: kind === 'ore'
            // Ore cannot be sent; refining is the only thing to do with it.
            ? [{ icon: 'icon-refine', title: 'Refine ore into alpha', onClick: function () {
                H.confirmModal('Refine this ore?', H.el('div', null, 'It becomes alpha once the proof completes.'), 'Refine', function () {
                  invoke('mcp_action', { action: 'refine', args: {} })
                    .then(function (msg) { Board.stamp && Board.stamp(String(msg).split('\n')[0]); T.refresh(ctx.id, true); })
                    .catch(function (e) { Board.stamp && Board.stamp('refine: ' + e); });
                });
              } }]
            : (a.sendable === false ? [] : [{ icon: 'icon-send-alpha', title: 'Deliver', onClick: function () { add('deliver', {}); } }]) }));
        });
        host.appendChild(table);
      }).catch(function (e) { fail(host, 'inventory', e); });
    },
  });

  // ── System health (mcp_health) ───────────────────────────────────────────
  // ── What to do next ──────────────────────────────────────────────────────
  // The board's default view leads with recommended moves; the Terminal had
  // no equivalent, so a console full of readings never said which one mattered
  // this minute. Every line here is DERIVED from a reading the other cards
  // already show, and opens the card that fixes it — nothing is invented, and
  // a quiet game says so rather than manufacturing advice.
  T.register('next', {
    label: 'What to do next', defaultWidth: 2, single: true,
    describe: function () { return 'What to do next'; }, cadenceMs: 30000,
    render: function (host) {
      var soft = function (cmd, args) { return invoke(cmd, args).catch(function () { return null; }); };
      return Promise.all([
        soft('mcp_energy'), soft('mcp_health'), soft('mcp_tx_snapshot'),
        soft('mcp_infusions'), soft('mcp_raids'), soft('mcp_war_bundle'), soft('mcp_work'),
      ]).then(function (r) {
        var energy = r[0] || {}, health = r[1] || {}, tx = r[2] || {}, fuel = r[3] || {};
        var raids = r[4] || {}, war = r[5] || {}, work = r[6] || {};
        var moves = [];
        var add1 = function (m) { moves.push(m); };

        var brown = ((energy.players) || []).filter(function (x) { return Number(x.margin_pct) <= 0; });
        if (brown.length) add1({ urgency: 'bad', icon: 'sui-icon-energy',
          title: brown.length + ' player' + (brown.length === 1 ? '' : 's') + ' in brownout',
          why: 'their structs switch off until they have power', card: 'halt', label: 'Power margins' });

        var ours = ((raids.raids) || []).filter(function (x) { return x.live && x.our_side === 'defender'; });
        if (ours.length) add1({ urgency: 'bad', icon: 'icon-raid',
          title: ours.length + ' raid' + (ours.length === 1 ? '' : 's') + ' against us, live',
          why: 'ore leaves the planet when the raid resolves', card: 'raids', params: { scope: 'live' }, label: 'Raids' });

        if (health && (health.loops_wedged || 0) > 0) add1({ urgency: 'bad', icon: 'icon-alert',
          title: H.fmtInt(health.loops_wedged) + ' loop' + (health.loops_wedged === 1 ? '' : 's') + ' wedged',
          why: 'the automation has stopped doing that job', card: 'health', label: 'System health' });

        var failed = ((tx.history) || []).filter(function (h) { return h.outcome !== 'success' && h.outcome !== 'skipped'; });
        if (failed.length >= 3) add1({ urgency: 'warn', icon: 'icon-transfers',
          title: H.fmtInt(failed.length) + ' transactions failed recently',
          why: 'the actions they carried never happened', card: 'results', params: { outcome: 'failed' }, label: 'Tx results' });

        var dead = ((fuel.totals) || {}).dead_fuel_ualpha || 0;
        if (dead > 0) add1({ urgency: 'warn', icon: 'sui-icon-alpha-matter',
          title: H.fmtAlpha(dead) + ' of staked alpha earns nothing',
          why: 'it is in a reactor that makes no capacity', card: 'fuel', label: 'Reactor fuel' });

        var go = ((war.targets) || []).filter(function (t) { return !t.blocked_by; });
        if (go.length && ((war.raid) || {}).enabled) add1({ urgency: 'ok', icon: 'icon-raid',
          title: go.length + ' target' + (go.length === 1 ? '' : 's') + ' are GO',
          why: 'scored, unblocked, and holding ore', card: 'targets', label: 'Target board' });

        var hc = work.hash_config || {}, counts = work.counts || {};
        if (hc.enabled === false) add1({ urgency: 'warn', icon: 'icon-computer',
          title: 'Hashing is paused',
          why: 'no mining, refining, building or raiding can complete', card: 'pow', label: 'Proof queue' });
        else if ((counts.waiting || 0) > (hc.max_concurrent || 0) * 4) add1({ urgency: 'warn', icon: 'icon-in-progress',
          title: H.fmtInt(counts.waiting) + ' proofs are waiting',
          why: 'the queue is deeper than the engine can work through', card: 'tasks', label: 'Proof tasks' });

        host.innerHTML = '';
        var RANK = { bad: 0, warn: 1, ok: 2 };
        moves.sort(function (a, b) { return RANK[a.urgency] - RANK[b.urgency]; });
        cap(host, moves.length ? moves.length + ' thing' + (moves.length === 1 ? '' : 's') + ' worth doing' : 'nothing needs you');
        if (!moves.length) { host.appendChild(H.stateBlock('info', 'Every reading this card watches is healthy.')); return; }
        var table = H.resultTable();
        moves.forEach(function (m) {
          table.appendChild(window.StructsCards.row({
            kind: 'move',
            emblem: window.StructsCards.emblem.glyph(m.icon, 'sm', m.urgency === 'bad' ? 'enemy' : m.urgency === 'warn' ? 'warning' : 'player'),
            title: m.title, id: m.label, hideId: true, sub: m.why,
            state: m.urgency === 'bad' ? 'bad' : m.urgency === 'warn' ? 'warn' : 'live',
          }, {
            onClick: function () { add(m.card, m.params || {}); },
            doors: [{ icon: 'icon-link-out', title: 'Open ' + m.label, onClick: function () { add(m.card, m.params || {}); } }],
          }));
        });
        host.appendChild(table);
      }).catch(function (e) { fail(host, 'next moves', e); });
    },
  });

  // The ops feed used to be a card here — the app's own rows in the same
  // shape as the chain tape, with nothing on either card saying which was
  // which. It is now the "Our loops" lane of the rebuilt FEED card
  // (board-terminal.js): one feed, two sources, each row labelled.

  /* ── FLEET: staging, for anyone on the roster ────────────────────────────
   *
   * A raid needs the fleet AT the planet, so `move_fleet` is the verb between
   * reading a target and taking it — and it was primary-only, because
   * `action_move_fleet` reads the fleet id out of GAME_STATE. The fleet you
   * want to stage is usually a worker's.
   *
   * `terminal_fleet_where` is a snapshot read (free), and it reads the FLEET's
   * own location rather than the player's planet, which follows the fleet on
   * arrival and so can never tell you that you are away.
   *
   * The home guard lives in the policy engine and is applied server-side for
   * the primary: leaving home arms our own raid clock and exposes the Command
   * Ship. The card does not restate it — a blocked move comes back saying so.
   */
  T.register('fleet', {
    label: 'Move a fleet', defaultWidth: 1,
    describe: function (p) { return 'Fleet · ' + (p.id || 'primary'); },
    params: [{ key: 'id', label: 'Player', kind: 'id', kinds: [1], placeholder: '1-194' }],
    cadenceMs: 30000,
    render: function (host, p, ctx) {
      if (p.id) T.retitlePlayer(ctx, 'Fleet · ', p.id);
      return invoke('terminal_fleet_where', { player: p.id || 'primary' }).then(function (d) {
        host.innerHTML = '';
        d = d || {};
        host.appendChild(tiles([
          ['fleet', String(d.fleet_id || '—')],
          ['standing at', String(d.at || '—'), null, d.away ? 'bad' : 'ok'],
          ['home', String(d.home || '—')],
        ]));
        if (d.away) host.appendChild(H.alertLine('Away from home — the raid clock is running and the Command Ship is exposed', 'icon-alert'));
        var slot = H.el('div', 'tm-ticket-slot');
        var doors = [{ label: 'Move', primary: true, onClick: function () {
          slot.innerHTML = '';
          slot.appendChild(ticket({
            cta: 'Move',
            fields: [{ key: 'destination', label: 'Destination', placeholder: '2-…' }],
            confirm: function (v) {
              if (!v.destination) return null;
              return { title: 'Move the fleet?', cta: 'Move', rows: [
                ['Fleet', String(d.fleet_id || '—')],
                ['From', String(d.at || '—')],
                ['To', String(v.destination)],
                ['Signing as', String(d.player || 'primary')],
              ] };
            },
            submit: function (v) {
              if (!v.destination) return Promise.reject('destination required');
              return invoke('terminal_fleet_move', { player: d.player || 'primary', destination: v.destination })
                .then(function (msg) { Board.stamp && Board.stamp(String(msg).split('\n')[0]); });
            },
            done: function () { T.refresh(ctx.id, true); },
          }));
        } }];
        // Retreat is always allowed — the guard never blocks the way back.
        if (d.away && d.home) doors.push({ label: 'Return home', onClick: function () {
          slot.innerHTML = '';
          slot.appendChild(ticket({
            cta: 'Return home',
            confirm: function () {
              return { title: 'Bring the fleet home?', cta: 'Return', rows: [['Fleet', String(d.fleet_id || '—')], ['To', String(d.home)]] };
            },
            submit: function () {
              return invoke('terminal_fleet_move', { player: d.player || 'primary', destination: d.home })
                .then(function (msg) { Board.stamp && Board.stamp(String(msg).split('\n')[0]); });
            },
            done: function () { T.refresh(ctx.id, true); },
          }));
        } });
        host.appendChild(doorRow(doors));
        host.appendChild(slot);
      }).catch(function (e) { fail(host, 'fleet', e); });
    },
  });
  T.register('health', {
    label: 'System health', describe: function () { return 'System health'; }, cadenceMs: 15000,
    render: function (host) {
      return invoke('mcp_health').then(function (h) {
        host.innerHTML = '';
        if (Board.healthTiles) host.appendChild(Board.healthTiles(h));
        else host.appendChild(H.row('Status', String((h && h.status) || 'unknown')));
        // "Healthy" with no detail hides WHICH part was unwell, and the feed
        // is where the watchdog says what it did about it.
        var up = function (v) { return v === 'ok' || v === 'up' || v === true; };
        [['Signing bridge', h && h.signing_bridge], ['Grass stream', h && h.grass], ['Guild auth', h && h.guild_auth]].forEach(function (r) {
          if (r[1] == null || r[1] === '') return;
          host.appendChild(H.row(r[0], String(r[1]), up(r[1]) ? 'icon-success' : 'icon-alert'));
        });
        if (h && (h.loops_overdue || h.loops_wedged)) {
          host.appendChild(H.alertLine(H.fmtInt(h.loops_overdue || 0) + ' loops overdue · ' + H.fmtInt(h.loops_wedged || 0) + ' wedged', 'icon-alert'));
        }
        /* `resync` is the verb for the state this card is FOR: a stream that
         * has stopped, a bridge that has gone quiet. Soft re-syncs game state
         * and reconnects the event stream; hard reloads the page, which drops
         * anything unsaved, so it is the one behind the ticket. */
        var slot = H.el('div', 'tm-ticket-slot');
        host.appendChild(doorRow([
          { label: 'What the watchdog did', onClick: function () { add('feed', {}); } },
          { label: 'Re-sync', onClick: function () {
            slot.innerHTML = '';
            slot.appendChild(ticket({
              cta: 'Re-sync',
              fields: [{ key: 'hard', label: 'Depth', kind: 'choice',
                options: [{ value: 'soft', label: 'soft · re-sync state and reconnect' }, { value: 'hard', label: 'hard · reload the page' }] }],
              confirm: function (v) {
                return { title: 'Re-sync?', cta: 'Re-sync', rows: [
                  ['Depth', v.hard === 'hard' ? 'hard' : 'soft'],
                  ['Effect', v.hard === 'hard' ? 'reloads the page' : 're-syncs game state and reconnects the stream'],
                ] };
              },
              submit: function (v) {
                return invoke('mcp_action', { action: 'resync', args: { hard: v.hard === 'hard' } })
                  .then(function (msg) { Board.stamp && Board.stamp(String(msg).split('\n')[0]); });
              },
            }));
          } },
        ]));
        host.appendChild(slot);
      }).catch(function (e) { fail(host, 'health', e); });
    },
  });

  /* ── Deliver ──────────────────────────────────────────────────────────────
   *
   * Was `transfer.html` in an iframe, and every problem it had was that one
   * problem: a whole DOCUMENT pretending to be a card. It carried its own
   * `.sui-panel`, its own nav bar, its own close button and the game's
   * menu-page scaler, so the card drew a frame around a frame, the header sat
   * a screen's border too low, the type came out at 2× past 1152px, and the
   * panel tools the card owns had nowhere to live. Patching each of those in
   * `embed.css` was treating symptoms of the embed itself.
   *
   * So: a card, drawn here, from the same parts every other card uses.
   *
   * The shape keeps the one genuinely good idea the old window had — a
   * payment names two PEOPLE, and seeing the recipient's face and id is what
   * catches a mis-send before it is signed, which an address never does. The
   * amount is the only number you are deciding, so it is the only number
   * drawn large; balance, what you would be left with, and which queue signs
   * it are facts beside it.
   */
  T.register('deliver', {
    label: 'Deliver', cadenceMs: 0,
    describe: function (p) { return 'Deliver' + (p && p.to ? ' · ' + (p.name || p.to) : ''); },
    params: [{ key: 'to', label: 'Send to', kind: 'id', kinds: [1], placeholder: '1-61' }],
    render: function (host, p, ctx) {
      var S = { from: null, picking: false, assets: [], denom: null, base: 0, unit: null,
                to: null, preview: null, timer: null, busy: false };
      host.innerHTML = '';
      /* One element owns the card's width so both halves of the layout can ask
       * about it — the parties stack and the amount's caption drops under its
       * control at a one-wide card, and both go back on one line at two. The
       * CARD's width, not the viewport's: this can be one of three columns or
       * a popped-out window, and the viewport says nothing about either. */
      var root = H.el('div', 'deliver');
      var parties = H.el('div', 'deliver-parties');
      var amountHost = H.el('div', 'deliver-amount-host');
      var facts = H.el('div', 'deliver-facts');
      var note = H.el('div', 'deliver-note');
      var actions = H.el('div', 'deliver-actions');
      /* Balance and Send are one line, not two. They are the same thought —
       * what you have, and the button that spends it — and stacking them put
       * a band of empty card between a figure and the control it governs. */
      var bar = H.el('div', 'deliver-bar');
      bar.appendChild(facts);
      bar.appendChild(actions);
      [parties, amountHost, note, bar].forEach(function (n) { root.appendChild(n); });
      host.appendChild(root);

      function asset() {
        for (var i = 0; i < S.assets.length; i++) if (S.assets[i].denom === S.denom) return S.assets[i];
        return null;
      }
      /* Alpha rides the shared ladder so a figure copied off any other card
       * pastes back in. A guild token has only the two rungs its guild named. */
      function rungs(a) {
        if (!a || a.denom === 'ualpha') return null;
        var out = [], exp = Number(a.exponent) || 0;
        if (exp > 0 && a.display_name) out.push({ label: a.display_name, mul: Math.pow(10, exp) });
        out.push({ label: a.base_name || a.denom, mul: 1 });
        return out;
      }
      function assetName(a) { return a ? (a.denom === 'ualpha' ? 'alpha' : (a.display_name || a.denom)) : ''; }
      /* `amount` is the FLOORED display figure; `amount_p` is the precise base
       * one. Spending the first would send whole Alpha when the player holds
       * 40230.7, and MAX off it leaves the remainder stranded. */
      function baseOf(a) { return Number(a && a.amount_p != null ? a.amount_p : (a && a.amount) || 0) || 0; }

      // ── The two parties ──────────────────────────────────────────────────
      function person(role, o, extra, onClear) {
        var box = H.el('div', 'deliver-party sui-screen');
        box.appendChild(H.el('div', 'fstat-l', role));
        var line = PC() && PC().parts.personLine
          ? PC().parts.personLine({ id: o.id, name: o.name, tag: o.tag, pfp: o.pfp }, {})
          : H.el('div', null, String(o.name || o.id || ''));
        if (line) box.appendChild(line);
        /* One tiny footer carrying both. An address is lowercase bech32 —
         * `fstat-l` upper-cases, which made structs1zpta…dk4q6s read as
         * something you could not paste back — and the link takes its size by
         * INHERITANCE, because SUI's `a:link` out-specifies any type class
         * put on the anchor itself. */
        var foot = H.el('div', 'deliver-foot sui-text-tiny');
        if (extra) foot.appendChild(H.el('span', 'deliver-addr', extra));
        if (onClear) {
          var a = H.el('a', 'deliver-clear', 'change');
          a.href = 'javascript:void(0)';
          a.addEventListener('click', onClear);
          foot.appendChild(a);
        }
        if (foot.childNodes.length) box.appendChild(foot);
        return box;
      }
      /* ── One picker, both sides ────────────────────────────────────────────
       *
       * The slot IS the search: an empty party box with no way to find anyone
       * was the old window's dead end, and it was only ever fixed for the
       * recipient — the payer was hardcoded to the primary, so an account that
       * holds the Alpha could not be the one to spend it.
       *
       * What differs between the two sides is the CANDIDATE SET, not the
       * interaction:
       *
       *   TO   — the whole galaxy (`mcp_player_search`). Anyone can be paid.
       *   FROM — the roster only (`mcp_roster`). A payer is an account we hold
       *          a key to; offering the galaxy here would list payers nobody
       *          at this desk can sign as, and every pick would fail at the
       *          signer instead of at the picker.
       *
       * So `find` is the only thing the two calls disagree about. */
      function picker(role, opts) {
        var box = H.el('div', 'deliver-party sui-screen');
        box.appendChild(H.el('div', 'fstat-l', role));
        var input = H.textBox('', opts.placeholder, function () {});
        // A name or an id, never prose: macOS autocorrect offered "Jpeg" for jpeg.
        ['autocomplete', 'autocorrect', 'autocapitalize'].forEach(function (a) { input.setAttribute(a, 'off'); });
        input.setAttribute('spellcheck', 'false');
        box.appendChild(H.field('', input));
        var hits = H.el('div', 'deliver-hits');
        box.appendChild(hits);
        var timer = null;
        /* An id is not a name, and half an id is neither.
         *
         * Every keystroke went to the guild API's name search, so typing
         * `1-61` sent `1-` — which that API rejects — and the card printed its
         * 400 verbatim: a URL, a JSON body and the words "this value is not
         * valid", upper-cased across six lines, in place of the answer. A
         * player id is resolved here, and a PARTIAL one is not a question
         * worth asking anyone. */
        function idish(q) { return /^\d+-/.test(q); }
        function whole(q) { return /^\d+-\d+$/.test(q); }
        function say(text) { hits.innerHTML = ''; if (text) hits.appendChild(H.el('div', 'fstat-l', text)); }
        function draw(list, empty) {
          hits.innerHTML = '';
          list.slice(0, 5).forEach(function (r) {
            var row = PC() && PC().parts.personLine
              ? PC().parts.personLine({ id: r.id, name: r.name, tag: r.tag, pfp: r.pfp },
                  { cls: 'deliver-hit', onClick: function () { opts.pick(r); } })
              : null;
            if (row) hits.appendChild(row);
          });
          if (!hits.childNodes.length) say(empty);
        }
        function run() {
          var q = String(input.value || '').trim();
          if (opts.enterResolves && whole(q)) { say('press enter for ' + q); return; }
          if (opts.enterResolves && (idish(q) || q.length < 2)) { say(''); return; }
          opts.find(q).then(function (list) {
            if (String(input.value || '').trim() !== q) return;   // a later keystroke owns the box
            draw(list, q ? opts.empty : '');
          // Never the raw failure: it is a wall of URL and JSON where the
          // answer goes, and there is nothing in it the player can act on.
          }).catch(function () { say('search unavailable'); });
        }
        input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, 250); });
        /* A whole id needs no search: it is already the answer. Only the
         * recipient side takes one — a payer typed as a bare id we do not hold
         * a key to is a pick that can only fail later. */
        if (opts.enterResolves) {
          input.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter') return;
            var v = String(input.value || '').trim();
            if (whole(v)) { e.preventDefault(); opts.pick({ id: v }); }
          });
        }
        /* The roster opens showing its richest accounts rather than an empty
         * box: "who can afford this" is the actual question a payer picker is
         * asked, and a list of eight hundred callsigns nobody can recall is
         * not a list you type your way into blind. */
        if (opts.openWith) opts.openWith().then(function (l) { draw(l, ''); }).catch(function () {});
        return box;
      }

      /* An id is not a name, and half an id is neither.
       *
       * Every keystroke used to go to the guild API's name search, so typing
       * `1-61` sent `1-` — which that API rejects — and the card printed its
       * 400 verbatim: a URL, a JSON body and the words "this value is not
       * valid", upper-cased across six lines, in place of the answer. A player
       * id is resolved by Enter, and a PARTIAL one is not a question worth
       * asking anyone. */
      function findGalaxy(q) {
        return invoke('mcp_player_search', { query: q }).then(function (res) {
          return ((res && (res.results || res.players)) || res || []).map(function (r) {
            return { id: r.player_id, name: r.name || r.username, tag: r.guild_tag, pfp: r.pfp || r.pfp_attrs };
          });
        });
      }
      /* The roster is already cached and already whole, so it is filtered HERE
       * rather than asked of a server — an eight-hundred-row list is a
       * substring match, not a round trip per keystroke. */
      function rosterRows(q, byWealth) {
        return invoke('mcp_roster', { refreshIfOlderMs: 120000 }).then(function (snap) {
          var rows = (snap && snap.rows) || [];
          var needle = String(q || '').trim().toLowerCase();
          if (needle) {
            rows = rows.filter(function (r) {
              return String(r.player_id || '').toLowerCase().indexOf(needle) >= 0
                || String(r.name || '').toLowerCase().indexOf(needle) >= 0;
            });
          }
          if (byWealth) rows = rows.slice().sort(function (a, b) { return (b.alpha_ualpha || 0) - (a.alpha_ualpha || 0); });
          return rows.map(function (r) {
            return {
              // `who` is what the signer is asked for: the primary is a ROLE,
              // and a vplayer is its player id. `resolve_player` reads both.
              who: r.role === 'primary' ? 'primary' : r.player_id,
              id: r.player_id, name: r.name, pfp: r.pfp_attrs, tag: null,
            };
          });
        });
      }
      /* Switching payer invalidates everything downstream: a different account
       * holds different assets, so the chosen denom, the typed amount and the
       * preview are all answers to a question that is no longer being asked. */
      function choosePayer(row) {
        S.picking = false;
        S.from = { who: row.who, id: row.id, name: row.name, pfp: row.pfp, tag: row.tag, address: null };
        S.denom = null; S.base = 0; S.unit = null; S.preview = null;
        setNote('', '');
        paint();
        load().then(function () { schedule(); });
      }

      function choose(playerId, name, pfp, tag) {
        S.to = { id: playerId, name: name, pfp: pfp, tag: tag, address: null };
        paint();
        invoke('matrix_resolve_payable', { playerId: playerId }).then(function (intent) {
          if (!intent || !intent.to) return;
          /* The resolver's `name` is the address book's, and falls back to
           * the id — which must not beat a real name the caller already had
           * ("TO 1-61 #1-61" on a card that knew JPEG). */
          var known = intent.name && intent.name !== (intent.playerId || playerId) ? intent.name : null;
          S.to = { id: intent.playerId || playerId, name: name || known, pfp: pfp, tag: tag, address: intent.to };
          paint(); schedule();
        }).catch(function () {
          S.preview = null;
          setNote('error', 'no payable address for ' + playerId);
          paintActions();
        });
      }

      function setNote(kind, text) {
        note.innerHTML = '';
        if (text) note.appendChild(H.stateBlock(kind, text));
      }

      // ── Preview ──────────────────────────────────────────────────────────
      function schedule() {
        if (S.timer) clearTimeout(S.timer);
        S.timer = setTimeout(preview, 250);
      }
      function preview() {
        if (!S.to || !S.to.address || !S.denom || !S.base) { S.preview = null; paintFacts(); return; }
        invoke('mcp_transfer_preview', { from: (S.from && S.from.who) || 'primary', to: S.to.address, denom: S.denom, amount: S.base })
          .then(function (pv) {
            S.preview = pv;
            setNote(pv && pv.ok ? '' : 'error', pv && pv.problems && pv.problems.length ? pv.problems.join(' · ') : '');
            paintFacts();
          })
          .catch(function (e) { S.preview = null; setNote('error', String(e)); paintFacts(); });
      }

      function send() {
        if (S.busy || !S.preview || !S.preview.ok) return;
        S.busy = true; paintActions();
        invoke('mcp_transfer_execute', { from: (S.from && S.from.who) || 'primary', to: S.to.address, denom: S.denom, amount: S.base })
          .then(function () {
            S.busy = false; S.base = 0; S.preview = null;
            setNote('ok', 'sent to ' + (S.to.name || S.to.id));
            return load();
          })
          .catch(function (e) { S.busy = false; setNote('error', String(e)); paintActions(); });
      }

      // ── Paint ────────────────────────────────────────────────────────────
      function paintFacts() {
        facts.innerHTML = '';
        var a = asset();
        if (!a) return;
        var bal = baseOf(a);
        var f = function (label, value) {
          /* Supporting facts, not the decision: the amount is the one figure
           * at reading size, and "primary signing queue" at 16px shouted over
           * it. */
          var w = H.el('span', 'deliver-fact');
          w.appendChild(H.el('span', 'fstat-l', label));
          w.appendChild(H.el('b', 'sui-text-tiny', value));
          facts.appendChild(w);
        };
        f('balance', H.fmtAmountIn(a, bal));
        if (S.base) f('after', H.fmtAmountIn(a, Math.max(0, bal - S.base)));
        if (S.preview && S.preview.route) f('route', S.preview.route);
        paintActions();
      }
      function paintActions() {
        actions.innerHTML = '';
        var ready = !!(S.preview && S.preview.ok) && !S.busy;
        var a = H.el('a', 'sui-screen-btn ' + (ready ? 'sui-mod-primary' : 'sui-mod-secondary'));
        a.href = 'javascript:void(0)';
        a.appendChild(H.el('i', 'icon-send-alpha'));
        a.appendChild(H.el('span', null, S.busy ? ' Sending…' : ' Send'));
        /* The QUANTITY escapes the button's face. `sui-screen-btn` is set in
         * ExtremeHazard, which has no lowercase — so a send of 1μg read
         * "SEND 1MG" on the one control whose whole job is to state, exactly,
         * what is about to be signed. Unit strings are case-bearing (μg, mg,
         * Kg, Tg are four different amounts) and belong in DirectiveZero. */
        if (!S.busy && S.base && asset()) {
          a.appendChild(document.createTextNode(' '));
          a.appendChild(H.el('span', 'deliver-qty', H.fmtAmountIn(asset(), S.base)));
        }
        if (!ready) a.classList.add('deliver-off');
        else a.addEventListener('click', send);
        actions.appendChild(a);
      }
      function paintAmount() {
        amountHost.innerHTML = '';
        var a = asset();
        // Nothing sendable is a STATE, not an empty card with a dead button.
        if (!a) { amountHost.appendChild(H.stateBlock('info', 'nothing sendable in this wallet')); return; }
        var opts = {
          kind: 'alpha', rungs: rungs(a), base: S.base, max: baseOf(a),
          onChange: function (base, unit) { S.base = base; S.unit = unit; paintFacts(); schedule(); },
        };
        /* WHICH asset first, then how much of it. Always shown, even holding
         * nothing but Alpha: the list IS the answer to "what can I send", and
         * a control that appears only once you happen to hold a second token
         * is one nobody knows exists. Alpha sorts first and is the default. */
        var sel = H.selectBox(S.denom, S.assets.map(function (x) {
          return { value: x.denom, label: assetName(x) + ' · ' + H.fmtAmountIn(x, baseOf(x)) };
        }), function (dn) { S.denom = dn; S.unit = null; S.base = 0; paintAmount(); paintFacts(); schedule(); });
        amountHost.appendChild(H.field('Asset', sel));
        if (S.unit) opts.unit = S.unit;
        var af = H.amountField('Amount', opts);
        var input = af.querySelector('.amount-input');
        if (input) input.classList.add('sui-text-paragraph');
        amountHost.appendChild(af);
      }
      function paint() {
        parties.innerHTML = '';
        parties.appendChild(S.picking
          ? picker('FROM', {
              placeholder: 'callsign or 1-61',
              empty: 'nobody on the roster by that name',
              find: function (q) { return rosterRows(q, false); },
              openWith: function () { return rosterRows('', true); },
              pick: choosePayer,
            })
          : person('FROM', S.from || { id: 'primary' },
              S.from && S.from.address ? shortAddr(S.from.address) : null,
              function () { S.picking = true; paint(); }));
        /* `icon-arrow`, not `icon-arrow-right`: the latter is not in the icon
         * font, so this drew an empty box between the two parties and the
         * direction of the payment was carried by the labels alone. */
        var ar = H.el('div', 'deliver-arrow');
        ar.appendChild(H.el('i', 'sui-icon sui-icon-sm icon-arrow'));
        parties.appendChild(ar);
        parties.appendChild(S.to
          ? person('TO', S.to, S.to.address ? shortAddr(S.to.address) : 'resolving…',
              function () { S.to = null; S.preview = null; setNote('', ''); paint(); paintFacts(); })
          : picker('TO', {
              placeholder: 'name or 1-61',
              empty: 'no one by that name',
              enterResolves: true,
              find: findGalaxy,
              pick: function (r) { choose(r.id, r.name, r.pfp, r.tag); },
            }));
        paintAmount();
        paintFacts();
      }
      function shortAddr(a) {
        var s = String(a || '');
        return s.length > 20 ? s.slice(0, 12) + '…' + s.slice(-6) : s;
      }

      function load() {
        // Whoever is paying — the primary until somebody picks otherwise.
        var who = (S.from && S.from.who) || 'primary';
        return invoke('mcp_inventory', { player: who }).then(function (d) {
          /* `mcp_inventory` names the player `player_id`, the player card wants
           * `id`. Left unmapped the FROM side drew nothing at all — a payment
           * screen naming one of its two parties. The address comes from here
           * too, which is why a freshly picked payer is re-loaded rather than
           * trusted from the roster row: the roster carries no address. */
          var me = d && d.player;
          if (me) {
            /* "primary" is the ROLE this account plays, not what it is called.
             * Until the game window has reported a callsign the server still
             * answers with the label, and drawing it as the payer's name put a
             * person called "primary" on one side of the payment. An unnamed
             * player is shown by id, which `personLine` already does. */
            var nm = me.name && String(me.name) !== 'primary' ? me.name : null;
            S.from = { who: who, id: me.player_id || me.id, name: nm,
                       pfp: me.pfp || me.pfp_attrs, tag: me.guild_tag, address: me.address };
          }
          /* Whatever the SERVER says may leave a wallet, not a list kept here:
           * ore is not a bank asset at all and staking states are not
           * balances, and the two must never disagree. */
          S.assets = ((d && d.assets) || []).filter(function (x) { return x.sendable && baseOf(x) > 0; });
          S.assets.sort(function (x, y) {
            if (x.denom === 'ualpha') return -1;
            if (y.denom === 'ualpha') return 1;
            return String(x.display_name || x.denom).localeCompare(y.display_name || y.denom);
          });
          if (!asset()) { S.denom = S.assets.length ? S.assets[0].denom : null; S.unit = null; }
          paint();
        });
      }

      return load().then(function () {
        if (p && p.to) choose(String(p.to), p.name ? String(p.name) : null, null, null);
        // Handed a recipient by Comms: the same claim the window made.
        else invoke('matrix_take_pending_transfer').then(function (intent) {
          if (intent && intent.playerId) choose(intent.playerId, intent.name, intent.pfp_attrs, null);
        }).catch(function () {});
      });
    },
  });

  // ── Replication (terminal_replication · mcp_replicate) ───────────────────
  //
  // The no-decisions wrapper over launching virtual players: one button that
  // is always allowed, one switch, two counts, six figures. The card never
  // creates a player. A press is `queue += 1`; the auto_replicate loop births
  // what the machine can afford this round (energy room × hashing room × the
  // per-round cap) and pushes `replication` on every change, so the counts
  // move on the press and on each birth without waiting for the re-read.
  // Vocabulary is the card's — replicate / replicant / behavioural snapshot;
  // the commands keep launch / vplayer / profile.
  var RP = { cards: {}, listening: false };
  function rpListen() {
    if (RP.listening || !window.StructsEvents) return;
    RP.listening = true;
    window.StructsEvents.listen('replication', function (e) {
      var v = e && e.payload;
      if (!v) return;
      Object.keys(RP.cards).forEach(function (id) {
        var c = RP.cards[id];
        if (!c.host || !c.host.isConnected) { delete RP.cards[id]; return; }
        c.paint(v);
      });
    });
  }
  var rpRate = function (v, fmt) { return v == null || isNaN(v) ? '—' : fmt(v) + '/h'; };
  // The substation's per-connection share now and, while presses wait, what
  // it becomes once they are born — the keeper's own dilution rule, in amber.
  var energyValue = function (en) {
    if (!en || en.connection_capacity_mw == null) return '—';
    var node = H.el('span', 'rp-energy');
    node.appendChild(document.createTextNode(H.fmtWatts(en.connection_capacity_mw)));
    if (en.after_queue_mw != null && Number(en.queue) > 0) {
      node.appendChild(H.el('span', 'sui-text-warning rp-energy-after', ' → ' + H.fmtWatts(en.after_queue_mw)));
    }
    return node;
  };
  T.register('replication', {
    label: 'Replication', describe: function () { return 'Replication'; }, cadenceMs: 5000, defaultWidth: 1,
    render: function (host, p, ctx) {
      return invoke('terminal_replication').then(function (d) {
        var previousLimits = host.querySelector('.rp-limits');
        var limitsOpen = previousLimits && previousLimits.open;
        var previousFeedback = host.querySelector('.rp-feedback');
        var lastMessage = previousFeedback && !previousFeedback.hidden ? previousFeedback.textContent : '';
        host.innerHTML = '';
        var wrap = H.el('div', 'rp');
        var feedback = H.el('div', 'rp-feedback');
        feedback.setAttribute('role', 'status');
        feedback.hidden = true;
        function report(message) { feedback.hidden = false; feedback.textContent = message; }
        if (lastMessage) report(lastMessage);


        // The button, and the switch under it.
        var hero = H.el('div', 'rp-hero');
        var btn = H.el('a', 'sui-screen-btn sui-mod-primary rp-replicate');
        btn.href = 'javascript:void(0)';
        btn.appendChild(H.el('span', 'sui-text-display', 'Replicate'));
        hero.appendChild(btn);
        var cfg = d.config || { enabled: !!d.enabled };
        var auto = H.checkbox(!!d.enabled, 'Autonomous Replication', function (on) {
          var next = JSON.parse(JSON.stringify(cfg));
          next.enabled = on;
          var toggle = auto.querySelector('input');
          toggle.disabled = true;
          invoke('mcp_config_set', { domain: 'loop', payload: { loop: 'replicate', config: next } })
            .then(function () { cfg = next; toggle.disabled = false; report('Autonomous replication ' + (on ? 'enabled.' : 'disabled.')); })
            .catch(function () { toggle.disabled = false; toggle.checked = !!cfg.enabled; report('Could not confirm the replication setting. Refresh before trying again.'); });
        });
        auto.querySelector('input').setAttribute('aria-label', 'Autonomous Replication');
        hero.appendChild(auto);
        wrap.appendChild(hero);

        // The two counts. The queue's second line is the one word of state
        // that explains a number that is not moving: `held · energy`.
        var counts = H.el('div', 'rp-counts');
        var qV = H.el('span', 'sui-text-display'), qL2 = H.el('div', 'fstat-l fstat-l2 rp-queue-why hidden');
        var qWrap = H.el('div', 'fstat-v is-q'); qWrap.appendChild(qV);
        var qT = H.el('div', 'fstat rp-queue'); qT.appendChild(qWrap); qT.appendChild(H.el('div', 'fstat-l', 'Replication Queue')); qT.appendChild(qL2);
        var nV = H.el('span', 'sui-text-display');
        var nWrap = H.el('div', 'fstat-v is-n'); nWrap.appendChild(nV);
        var nT = H.el('div', 'fstat rp-replicants'); nT.appendChild(nWrap); nT.appendChild(H.el('div', 'fstat-l', 'Replicants'));
        counts.appendChild(qT); counts.appendChild(nT);
        wrap.appendChild(counts);

        var local = Number(d.queue) || 0;
        var paint = function (v) {
          if (v.queue != null) local = Number(v.queue) || 0;
          qV.textContent = String(local);
          if (v.replicants != null) nV.textContent = H.fmtInt(v.replicants);
          var inc = (v.incubating || []).length;
          var held = v.held && v.held.n ? Number(v.held.n) : 0;
          var parts = [];
          if (inc) parts.push(inc + ' incubating');
          if (held && v.held.reason) parts.push('held · ' + v.held.reason);
          qL2.textContent = parts.join(' · ');
          qL2.classList.toggle('hidden', !parts.length);
          qL2.classList.toggle('is-held', !!(held && v.held.reason));
        };
        paint(d);
        // The press shows before the round trip. The TRUTH arrives as the
        // `replication` event Rust pushes on every change — never from the
        // command's answer, which can land after a later event (a birth) and
        // would drag the count back to a stale number. A refusal takes the
        // press back.
        btn.addEventListener('click', function () {
          local += 1;
          qV.textContent = String(local);
          invoke('mcp_replicate', { n: 1 })
            .catch(function () {
              report('Replication request unconfirmed. Checking the queue before you retry.');
              invoke('terminal_replication').then(function (latest) {
                paint(latest);
                report('Queue refreshed. Review it before retrying the unconfirmed request.');
              }, function () { qV.textContent = '—'; report('Queue unavailable. Refresh before retrying the unconfirmed request.'); });
            });
        });
        RP.cards[ctx.id] = { host: host, paint: paint };
        rpListen();

        // The six figures.
        wrap.appendChild(H.el('div', 'rp-sep'));
        var en = d.energy, hs = d.hashing || {}, r = d.rates || {};
        var cpu = hs.cpu_1m == null ? null : Math.round(Number(hs.cpu_1m) * 100);
        var kd = r.kd;
        var strip = tiles([
          [['energy', 'per connection'], energyValue(en), 'sui-icon-energy',
            !en ? 'muted' : (d.room_reason === 'energy' ? 'bad' : 'ok')],
          [['hashing', hs.pending != null ? H.fmtInt(hs.pending) + ' waiting' : 'cpu · 1m'], cpu == null ? '—' : cpu + '%', 'icon-computer',
            cpu == null ? 'muted' : (hs.saturated || d.room_reason === 'hashing' ? 'bad' : null)],
          [['ore', 'production'], rpRate(r.ore_g_h, H.fmtOre), 'sui-icon-alpha-ore', r.ore_g_h == null ? 'muted' : 'ok'],
          [['alpha', 'production'], rpRate(r.alpha_ualpha_h, H.fmtAlpha), 'sui-icon-alpha-matter', r.alpha_ualpha_h == null ? 'muted' : 'ok'],
          [['raids', 'ore seized'], rpRate(r.seized_g_h, H.fmtOre), 'icon-raid', r.seized_g_h == null ? 'muted' : null],
          [['k/d', H.fmtInt(r.kills_24h || 0) + ' · ' + H.fmtInt(r.losses_24h || 0)], kd == null ? '—' : String(Math.round(Number(kd) * 10) / 10), 'sui-icon-destroyed',
            kd == null ? 'muted' : (Number(kd) >= 1 ? 'ok' : 'bad')],
        ]);
        strip.classList.add('rp-stats');
        wrap.appendChild(strip);
        var limits = H.el('details', 'rp-limits');
        limits.open = !!limitsOpen;
        limits.appendChild(H.el('summary', null, 'Replication limits'));
        [
          ['Replicant ceiling', cfg.ceiling == null ? '—' : (cfg.ceiling === 0 ? 'Unlimited' : H.fmtInt(cfg.ceiling))],
          ['Maximum per round', cfg.max_per_round == null ? '—' : H.fmtInt(cfg.max_per_round)],
          ['Round interval', cfg.interval_secs == null ? '—' : cfg.interval_secs + ' s'],
          ['Minimum power per connection', cfg.min_share_mw == null ? '—' : H.fmtWatts(cfg.min_share_mw)],
          ['CPU load ceiling', cfg.cpu_ceiling == null ? '—' : Math.round(cfg.cpu_ceiling * 100) + '%'],
          ['Busy backlog per worker', cfg.pending_per_worker == null ? '—' : String(cfg.pending_per_worker)],
          ['Random round size', cfg.random_rounds == null ? '—' : (cfg.random_rounds ? 'On' : 'Off')],
          ['Dry run', cfg.dry_run == null ? '—' : (cfg.dry_run ? 'On — no signups' : 'Off')]
        ].forEach(function (entry) { limits.appendChild(H.row(entry[0], entry[1])); });
        var edit = H.el('button', 'sui-screen-btn', 'Edit replication policy');
        edit.type = 'button';
        edit.addEventListener('click', function () {
          edit.disabled = true;
          invoke('open_terminal_card_new', { kind: 'page', params: { page: 'config:loops' } }).then(function () {
            edit.disabled = false;
          }, function () { edit.disabled = false; report('Could not open replication policy. Try again.'); });
        });
        limits.appendChild(edit);
        wrap.appendChild(limits);
        wrap.appendChild(feedback);
        host.appendChild(wrap);
      }).catch(function (e) { fail(host, 'replication', e); });
    },
  });

  // ── Energy (terminal_energy · mcp_energy_share · mcp_energy_keep) ────────
  //
  // The whole power system as one number, one bar and one button. Headroom
  // is the number; the bar is supply split Own · Shared · Rented with a
  // marker where the draw sits, and the lit stretch between the two IS the
  // headroom. The button follows the state: More power, Back online, Share
  // spare. Every move signs through a command that already exists (infuse,
  // agreement open, deactivate) except sharing, which is create-or-grow +
  // connect in one Rust call. No battery: that glyph is the charge bar.
  var EN = { cards: {} };
  // Grams, readable at any size: 1.57g · 855g · 16,302g · 16.3Mg.
  var enG = function (g) {
    g = Number(g) || 0;
    var a = Math.abs(g);
    if (a >= 1e6) return (g / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'Mg';
    if (a >= 1000) return H.fmtInt(Math.round(g)) + 'g';
    return g.toFixed(2) + 'g';
  };
  var enKw = function (mw) { return H.fmtWatts(Math.max(0, Number(mw) || 0)); };
  // The cheapest alpha-priced offer that can sell `needMw` for `days`, as a
  // quote: capacity and duration clamped to the provider's bounds, cost in g.
  function rentQuote(offers, needMw, days, blockSecs) {
    var blocks = Math.max(1, Math.round(days * 86400 / (blockSecs || 5.3)));
    var best = null;
    (offers || []).forEach(function (o) {
      var cmax = Number(o.capacity_max) || 0, cmin = Number(o.capacity_min) || 0;
      if (cmax && cmax < needMw) return;
      var cap = Math.max(needMw, cmin);
      var dmin = Number(o.duration_min) || 0, dmax = Number(o.duration_max) || 0;
      var dur = Math.max(blocks, dmin);
      if (dmax) dur = Math.min(dur, dmax);
      var rate = Number(o.rate_ualpha_per_mw_block) || 0;
      var costG = rate * cap * dur / 1e6;
      var perDayG = rate * cap * (86400 / (blockSecs || 5.3)) / 1e6;
      var q = { id: o.id, owner: o.owner, capacity_mw: Math.round(cap), duration_blocks: Math.round(dur),
        days: dur * (blockSecs || 5.3) / 86400, cost_g: costG, per_day_g: perDayG };
      if (!best || q.cost_g < best.cost_g) best = q;
    });
    return best;
  }
  function gramsFor(needMw, commission) {
    var keep = Math.min(1, Math.max(0.01, 1 - (Number(commission) || 0)));
    return Math.ceil(needMw / keep / 1e6 * 100) / 100;
  }
  // The supply bar. Scaled to the larger of supply and draw, with a little air.
  function supplyBar(d, extraMw) {
    var own = Number(d.own_mw) || 0, sh = Number(d.shared_mw) || 0, rn = Number(d.rented_mw) || 0;
    var supply = own + sh + rn, draw = Number(d.draw_mw) || 0, extra = Number(extraMw) || 0;
    var scale = Math.max(supply + extra, draw) * 1.08 || 1;
    var bar = H.el('div', 'en-bar');
    var seg = function (mw, cls) { if (mw <= 0) return; var i = H.el('i', 'en-seg ' + cls); i.style.flex = String(mw); bar.appendChild(i); };
    seg(own, 'is-own'); seg(sh, 'is-shared'); seg(rn, 'is-rented'); seg(extra, 'is-extra');
    seg(Math.max(0, draw - supply - extra), 'is-over');
    seg(Math.max(0, scale - Math.max(supply + extra, draw)), 'is-rest');
    var at = function (mw) { return (mw / scale * 100).toFixed(2) + '%'; };
    if (supply + extra > draw) {
      var gap = H.el('span', 'en-gap');
      gap.style.left = at(draw);
      gap.style.width = ((supply + extra - draw) / scale * 100).toFixed(2) + '%';
      bar.appendChild(gap);
    }
    var mk = H.el('span', 'en-mark'); mk.style.left = at(draw); bar.appendChild(mk);
    var lab = H.el('span', 'en-mark-l', 'draw ' + H.fmtWatts(draw));
    lab.style.left = at(draw);
    if (draw / scale > 0.75) lab.classList.add('is-right');
    bar.appendChild(lab);
    var wrap = H.el('div', 'en-barwrap'); wrap.appendChild(bar);
    var legend = H.el('div', 'en-legend');
    [['Own', own, 'is-own'], ['Shared', sh, 'is-shared'], ['Rented', rn, 'is-rented']].forEach(function (l) {
      if (!l[1]) return;
      var it = H.el('span', 'en-leg');
      it.appendChild(H.el('i', 'en-sw ' + l[2]));
      it.appendChild(H.el('span', 'fstat-l', l[0]));
      it.appendChild(H.el('span', 'en-leg-v', H.fmtWatts(l[1])));
      legend.appendChild(it);
    });
    wrap.appendChild(legend);
    return wrap;
  }
  var enBtn = function (label, cls, onClick) {
    var b = H.el('a', 'sui-screen-btn ' + (cls || 'sui-mod-primary'));
    b.href = 'javascript:void(0)';
    b.appendChild(H.el('span', 'sui-text-display', label));
    b.addEventListener('click', function () { if (!b.classList.contains('sui-mod-disabled')) onClick(b); });
    return b;
  };
  var enSmall = function (label, primary, onClick) {
    var b = H.el('a', 'sui-screen-btn ' + (primary ? 'sui-mod-primary' : 'sui-mod-secondary'), label);
    b.href = 'javascript:void(0)';
    b.addEventListener('click', function () { if (!b.classList.contains('sui-mod-disabled')) onClick(b); });
    return b;
  };
  // Amounts move along 1 · 2 · 3 · 5 · 10 · 20 · 30 · 50 · 100 …, so the same
  // two buttons reach 3 structs and 3,000 replicants in a few presses.
  function ladder(v, dir) {
    var steps = [];
    for (var k = 0; k < 13; k++) [1, 2, 3, 5].forEach(function (m) { steps.push(m * Math.pow(10, k)); });
    if (dir > 0) { for (var i = 0; i < steps.length; i++) if (steps[i] > v) return steps[i]; return v; }
    for (var j = steps.length - 1; j >= 0; j--) if (steps[j] < v) return steps[j];
    return v;
  }
  // The mockup's amount: − [+3 STRUCTS] + in the display face, what it is in
  // kW under it. Two SUI buttons around one number — nothing to type.
  function bigStep(value, min, max, label, sub, onChange) {
    var row = H.el('div', 'en-big');
    var btn = function (icon, next, off) {
      var b = H.el('a', 'sui-screen-btn sui-mod-secondary en-big-b' + (off ? ' sui-mod-disabled' : ''));
      b.href = 'javascript:void(0)';
      b.setAttribute('aria-label', icon === 'icon-add' ? 'more' : 'less');
      b.appendChild(H.el('i', 'sui-icon sui-icon-md ' + icon));
      b.addEventListener('click', function () { if (!off) onChange(next); });
      return b;
    };
    row.appendChild(btn('icon-subtract', Math.max(min, ladder(value, -1)), value <= min));
    var mid = H.el('div', 'en-big-mid');
    var v = H.el('span', 'sui-text-display en-big-v', label);
    v.style.setProperty('--n', String(Math.max(4, String(label).length)));
    mid.appendChild(v);
    if (sub) mid.appendChild(H.el('span', 'fstat-l en-big-s', sub));
    row.appendChild(mid);
    row.appendChild(btn('icon-add', Math.min(max, ladder(value, 1)), value >= max));
    return row;
  }
  // The flow's one action, full width like the card's main button, with a
  // quiet way back under it.
  function goRow(label, onGo, onBack) {
    var box = H.el('div', 'en-hero');
    box.appendChild(enBtn(label, 'sui-mod-primary', onGo));
    var back = H.el('a', 'en-back', 'Back');
    back.href = 'javascript:void(0)';
    back.addEventListener('click', onBack);
    box.appendChild(back);
    return box;
  }
  // The card counts in what the player grows: structs, then replicants.
  var enUnit = function (d) { return { name: d.unit === 'replicant' ? 'replicant' : 'struct', mw: Number(d.unit_mw) || Number(d.build_mw) || 500000 }; };
  var enCount = function (n, d) { var u = enUnit(d).name; return H.fmtInt(n) + ' ' + u + (n === 1 ? '' : 's'); };
  function enHead(d, afterMw) {
    var head = H.el('div', 'en-head');
    var dark = d.state === 'dark' && afterMw == null;
    var h = afterMw == null ? Number(d.headroom_mw) : afterMw;
    var v = H.el('span', 'sui-text-display en-v ' + (dark ? 'is-bad' : (afterMw == null && d.state === 'thin') ? 'is-warn' : 'is-ok'),
      dark ? 'Offline' : H.fmtWatts(h));
    head.appendChild(v);
    var room = Math.max(0, Math.floor(h / enUnit(d).mw));
    head.appendChild(H.el('span', 'fstat-l en-sub', dark
      ? H.fmtWatts(-h) + ' short'
      : 'room for ' + enCount(room, d) + (afterMw == null ? '' : ' · after')));
    return head;
  }

  T.register('energy', {
    label: 'Energy', describe: function () { return 'Energy'; }, cadenceMs: 15000, defaultWidth: 1,
    render: function (host, p, ctx) {
      var st = EN.cards[ctx.id] || (EN.cards[ctx.id] = { view: 'main', builds: 3, way: 'alpha', shareKw: null, note: null, busy: false });
      if (st.busy) return Promise.resolve();
      var redraw = function (fresh) {
        return invoke('terminal_energy', fresh ? { fresh: true } : {}).then(function (d) { draw(d); })
          .catch(function (e) { fail(host, 'energy', e); });
      };
      // Switch at once from the last read (a chain read takes seconds), then refresh.
      var go = function (view) { st.view = view; st.note = null; if (lastD) draw(lastD); redraw(false); };
      var run = function (label, steps) {
        st.busy = true; st.note = label + '…';
        noteEl && (noteEl.textContent = st.note);
        return steps().then(function (result) { st.view = 'main'; st.note = result && result.note || label + ' · done'; })
          .catch(function (e) { st.note = label + ' · ' + e; })
          .then(function () { st.busy = false; return redraw(true); });
      };
      var noteEl = null;
      // The confirm is INLINE: confirmModal does not appear in a popped-out
      // card window (the crew card found this), and ⌘K opens cards there.
      var lastD = null;
      var ask = function (title, body, cta, fn) { st.confirm = { title: title, body: body, cta: cta, fn: fn }; draw(lastD); };

      function draw(d) {
        lastD = d;
        host.innerHTML = '';
        var wrap = H.el('div', 'en');
        if (st.confirm) {
          var cf = st.confirm;
          wrap.appendChild(enHead(d));
          var box = H.el('div', 'en-confirm');
          box.appendChild(H.el('div', 'fstat-l en-confirm-t', cf.title));
          box.appendChild(cf.body);
          wrap.appendChild(box);
          var ca = H.el('div', 'en-actions');
          ca.appendChild(enSmall('Cancel', false, function () { st.confirm = null; draw(d); }));
          ca.appendChild(enSmall(cf.cta, true, function () { st.confirm = null; cf.fn(); }));
          wrap.appendChild(ca);
          host.appendChild(wrap);
          return;
        }
        var commission = d.reactor ? Number(d.reactor.commission) || 0 : 0.04;
        var build = enUnit(d).mw;

        if (st.view === 'more') {
          if (st.unitSeen !== d.unit) { st.unitSeen = d.unit; st.builds = d.unit === 'replicant' ? 1 : 3; }
          var need = st.builds * build;
          var grams = gramsFor(need, commission);
          // Rented power is connected to the substation the player is on and
          // split across everyone there — so to GET `need`, rent need × them.
          var conns = Math.max(1, Number(d.substation && d.substation.connections) || 1);
          var quote = rentQuote(d.offers, need * conns, 7, d.block_secs);
          var canAlpha = !!(d.reactor && d.reactor.ready && d.address) && grams <= Number(d.wallet_g || 0);
          if (!canAlpha && st.way === 'alpha' && quote) st.way = 'rent';
          wrap.appendChild(enHead(d));
          wrap.appendChild(bigStep(st.builds, 1, 999, '+' + enCount(st.builds, d), H.fmtWatts(need), function (n) { st.builds = n; draw(d); }));
          var way = function (key, name, cost, facts, ok) {
            var b = H.el('a', 'en-way' + (st.way === key ? ' is-on' : '') + (ok ? '' : ' is-off'));
            b.href = 'javascript:void(0)';
            var top = H.el('span', 'en-way-top');
            top.appendChild(H.el('span', 'en-way-n', name)); top.appendChild(H.el('span', 'en-way-c', cost));
            b.appendChild(top); b.appendChild(H.el('span', 'fstat-l', facts));
            if (ok) b.addEventListener('click', function () { st.way = key; draw(d); });
            return b;
          };
          wrap.appendChild(way('alpha', 'Use my alpha', enG(grams),
            canAlpha ? 'yours · take it back anytime' : 'wallet ' + enG(d.wallet_g), canAlpha));
          if (quote) {
            wrap.appendChild(way('rent', 'Rent', enG(quote.per_day_g) + ' / day',
              Math.round(quote.days) + ' days · ' + enG(quote.cost_g) + ' now · ' + (quote.owner || quote.id)
                + (conns > 1 ? ' · ' + H.fmtWatts(quote.capacity_mw) + ' onto ' + d.substation.id + ', ' + H.fmtInt(conns) + ' share it' : ''), true));
          } else if ((d.offers || []).length) {
            wrap.appendChild(way('rent', 'Rent', '—', 'no offer has ' + H.fmtWatts(need * conns) + (conns > 1 ? ' (' + H.fmtInt(conns) + ' share ' + d.substation.id + ')' : ''), false));
          }
          wrap.appendChild(goRow('Power up', function () {
            var body = H.el('div');
            if (st.way === 'rent' && quote) {
              body.appendChild(H.row('Rent', H.fmtWatts(quote.capacity_mw) + ' · ' + Math.round(quote.days) + ' days'));
              body.appendChild(H.row('Paid now', enG(quote.cost_g)));
              body.appendChild(H.row('From', quote.owner || quote.id));
              body.appendChild(H.row('Lands on', (d.substation && d.substation.id) || 'your substation'));
              body.appendChild(H.row('You get', '+' + H.fmtWatts(quote.capacity_mw / conns)));
              ask('Rent power', body, 'Rent', function () {
                run('Renting ' + H.fmtWatts(quote.capacity_mw), function () {
                  return invoke('mcp_energy_rent', { providerId: quote.id, capacity: quote.capacity_mw, duration: quote.duration_blocks });
                });
              });
            } else {
              body.appendChild(H.row('Use my alpha', enG(grams)));
              body.appendChild(H.row('Wallet after', enG(Number(d.wallet_g || 0) - grams)));
              body.appendChild(H.row('You get', '+' + H.fmtWatts(need)));
              ask('Power up', body, 'Power up', function () {
                run('Power up ' + grams.toFixed(2) + 'g', function () {
                  return invoke('mcp_infusion_infuse', { address: d.address, reactorId: d.reactor.id, amountUalpha: Math.round(grams * 1e6) });
                });
              });
            }
          }, function () { go('main'); }));
        } else if (st.view === 'share') {
          var spareKw = Math.floor((Number(d.spare_mw) || 0) / 1e6);
          // Start near a tenth of the spare, on the ladder.
          if (st.shareKw == null || st.shareKw > spareKw) st.shareKw = Math.max(1, Math.min(spareKw, ladder(Math.max(1, spareKw / 10) + 1e-9, -1) || 1));
          var shareMw = st.shareKw * 1e6;
          var dests = d.destinations || [];
          if (!st.dest || (st.dest !== 'market' && !dests.some(function (x) { return x.id === st.dest; }))) st.dest = dests.length ? dests[0].id : 'market';
          wrap.appendChild(enHead(d, Number(d.headroom_mw) - shareMw));
          wrap.appendChild(supplyBar({ own_mw: d.own_mw, shared_mw: d.shared_mw, rented_mw: d.rented_mw, draw_mw: Number(d.draw_mw) + shareMw }));
          wrap.appendChild(bigStep(st.shareKw, 1, Math.max(1, spareKw), H.fmtWatts(shareMw),
            'powers ' + enCount(Math.floor(shareMw / enUnit(d).mw), d) + ' · of ' + H.fmtWatts(Number(d.spare_mw) || 0) + ' spare',
            function (n) { st.shareKw = n; draw(d); }));
          // Who gets it: the guild's substation, the one you're on, the
          // crew's (where the replicants are) — or the market.
          var DEST_NAME = { guild: 'Guild', mine: 'My substation', crew: 'Cluster' };
          var chips = H.el('div', 'en-chips');
          dests.concat([{ key: 'market', id: 'market' }]).forEach(function (x) {
            var label = x.key === 'market' ? 'Market' : (DEST_NAME[x.key] || x.id) + ' · ' + H.fmtInt(Number(x.connections) || 0);
            var c = enSmall(label, st.dest === x.id, function () { st.dest = x.id; draw(d); });
            c.classList.add('en-chip');
            chips.appendChild(c);
          });
          wrap.appendChild(chips);
          var sa = H.el('div', 'en-hero');
          if (st.dest === 'market') {
            var rates = (d.offers || []).map(function (o) { return Number(o.rate_ualpha_per_mw_block) || 0; }).filter(function (r) { return r > 0; });
            if (st.rate == null) st.rate = rates.length ? Math.max(1, Math.round(Math.min.apply(null, rates))) : 1;
            if (st.maxDays == null) st.maxDays = 7;
            var perDay = 86400 / (Number(d.block_secs) || 5.3);
            var pr = H.el('div', 'en-step');
            pr.appendChild(H.stepper(st.rate, { min: 1, max: 1000000, step: 1, width: '6ch' }, function (n) { st.rate = n; draw(d); }));
            pr.appendChild(H.el('span', 'fstat-l', enG(st.rate * perDay) + ' per kW·day'));
            wrap.appendChild(pr);
            var dchips = H.el('div', 'en-chips');
            [1, 7, 30].forEach(function (n) {
              var c = enSmall('up to ' + n + 'd', st.maxDays === n, function () { st.maxDays = n; draw(d); });
              c.classList.add('en-chip');
              dchips.appendChild(c);
            });
            wrap.appendChild(dchips);
            wrap.appendChild(H.row('Earns when sold', '+' + enG(st.rate * shareMw * perDay / 1e6) + ' / day'));
            if (rates.length) wrap.appendChild(H.row('Cheapest offer now', enG(Math.min.apply(null, rates) * perDay) + ' per kW·day'));
            if (d.selling) wrap.appendChild(H.row('Adds to your offer', d.selling.provider_id));
            sa.appendChild(enBtn('Sell ' + H.fmtWatts(shareMw), 'sui-mod-primary', function () {
              var body = H.el('div');
              body.appendChild(H.row('Sell', H.fmtWatts(shareMw) + ' · open market'));
              body.appendChild(H.row('Price', enG(st.rate * perDay) + ' per kW·day'));
              body.appendChild(H.row('Agreements', '1 to ' + st.maxDays + ' days'));
              if (!d.selling) body.appendChild(H.row('Builds', 'a substation of yours + a provider on it'));
              ask('Sell power', body, 'Sell', function () {
                run('Selling ' + H.fmtWatts(shareMw), function () {
                  return invoke('mcp_energy_sell', { powerMw: shareMw, rate: st.rate, maxDays: st.maxDays });
                });
              });
            }));
          } else {
            var dx = dests.filter(function (x) { return x.id === st.dest; })[0] || {};
            var n = Number(dx.connections) || 0;
            if (n) wrap.appendChild(H.row('Each of ' + H.fmtInt(n) + ' on ' + dx.id, '+' + H.fmtWatts(shareMw / n)));
            if (dx.sharing) wrap.appendChild(H.row('Already sharing there', H.fmtWatts(dx.sharing.power_mw)));
            sa.appendChild(enBtn('Share ' + H.fmtWatts(shareMw), 'sui-mod-primary', function () {
              run('Sharing ' + H.fmtWatts(shareMw), function () { return invoke('mcp_energy_share', { powerMw: shareMw, destinationId: dx.id }); });
            }));
          }
          var sback = H.el('a', 'en-back', 'Back');
          sback.href = 'javascript:void(0)';
          sback.addEventListener('click', function () { go('main'); });
          sa.appendChild(sback);
          wrap.appendChild(sa);
        } else if (st.view === 'online') {
          var plan = d.online_plan || { pause: [], infuse_g: 0 };
          wrap.appendChild(enHead(d));
          var list = H.el('div', 'en-plan');
          var freed = 0;
          (plan.pause || []).forEach(function (s) { freed += Number(s.draw_mw) || 0; list.appendChild(H.row('Pause ' + s.name, '−' + H.fmtWatts(s.draw_mw))); });
          var gIn = Number(plan.infuse_g) || 0;
          if (gIn > 0) list.appendChild(H.row('Infuse ' + gIn.toFixed(2) + 'g', '+' + H.fmtWatts(gIn * 1e6 * (1 - commission))));
          list.appendChild(H.row('Command Ship', 'stays on'));
          wrap.appendChild(list);
          var after = Number(d.headroom_mw) + freed + gIn * 1e6 * (1 - commission);
          wrap.appendChild(H.row('After', after >= 0 ? '+' + H.fmtWatts(after) : H.fmtWatts(after) + ' short'));
          var oa = H.el('div', 'en-actions');
          oa.appendChild(enSmall('Back', false, function () { go('main'); }));
          if ((d.offers || []).length) oa.appendChild(enSmall('Rent instead', false, function () { st.way = 'rent'; st.builds = Math.max(1, Math.ceil(-Number(d.headroom_mw) / build) + 1); go('more'); }));
          oa.appendChild(enSmall('Do it', true, function () {
            run('Back online', function () {
              var chain = Promise.resolve();
              (plan.pause || []).forEach(function (s) {
                chain = chain.then(function () { return invoke('mcp_action', { action: 'deactivate', args: { struct_id: s.id } }); });
              });
              if (gIn > 0) chain = chain.then(function () {
                return invoke('mcp_infusion_infuse', { address: d.address, reactorId: d.reactor.id, amountUalpha: Math.round(gIn * 1e6) });
              });
              return chain;
            });
          }));
          wrap.appendChild(oa);
        } else {
          wrap.appendChild(enHead(d));
          wrap.appendChild(supplyBar(d));
          var hero = H.el('div', 'en-hero');
          if (d.state === 'dark') hero.appendChild(enBtn('Back online', 'sui-mod-primary en-bad', function () { go('online'); }));
          else if (d.state === 'spare') {
            hero.appendChild(enBtn('Share spare', 'sui-mod-primary', function () { go('share'); }));
            hero.appendChild(enSmall('More power', false, function () { go('more'); }));
          } else hero.appendChild(enBtn('More power', 'sui-mod-primary' + (d.state === 'thin' ? ' en-warn' : ''), function () { go('more'); }));
          var keep = d.keep || {};
          hero.appendChild(H.checkbox(!!keep.enabled, 'Keep me powered', function (on) {
            invoke('mcp_energy_keep', { enabled: on }).catch(function (e) { Board.stamp && Board.stamp('energy: ' + e); });
          }));
          wrap.appendChild(hero);
          (d.destinations || []).forEach(function (x) {
            if (!x.sharing || !(Number(x.sharing.power_mw) > 0)) return;
            var sh = H.el('div', 'en-line');
            sh.appendChild(H.el('span', 'fstat-l', 'Sharing ' + H.fmtWatts(x.sharing.power_mw) + ' with ' + x.id));
            sh.appendChild(enSmall('Stop', false, function () {
              run('Stopped sharing with ' + x.id, function () { return invoke('mcp_energy_share', { powerMw: 0, destinationId: x.id }); });
            }));
            wrap.appendChild(sh);
          });
          (d.destinations || []).forEach(function (x) {
            if (x.key !== 'crew' || x.supportable_more == null) return;
            wrap.appendChild(H.row('Cluster on ' + x.id, H.fmtInt(Number(d.replicants) || 0) + ' replicants · ' + H.fmtInt(Math.max(0, Number(x.supportable_more))) + ' more fit'));
          });
          if (d.selling) {
            var sl = d.selling, sold = Number(sl.agreements) || 0;
            var sell = H.el('div', 'en-line');
            sell.appendChild(H.el('span', 'fstat-l', 'Selling ' + (Number(sl.offered_mw) > 0 ? H.fmtWatts(sl.offered_mw) + ' ' : '') + 'on ' + sl.substation_id));
            sell.appendChild(H.el('span', 'fstat-l en-dim', sold
              ? H.fmtWatts(sl.sold_mw) + ' to ' + sold + ' · +' + enG(sl.income_g_day) + '/day'
              : 'no buyers yet'));
            wrap.appendChild(sell);
          }
          (d.rentals || []).forEach(function (r) {
            var days = (Number(r.blocks_remaining) || 0) * (Number(d.block_secs) || 5.3) / 86400;
            wrap.appendChild(H.row('Rented ' + H.fmtWatts(r.capacity), days >= 1 ? Math.floor(days) + 'd left' : Math.max(0, Math.round(days * 24)) + 'h left'));
          });
        }
        noteEl = H.el('div', 'fstat-l en-note' + (st.note ? '' : ' hidden'), st.note || '');
        wrap.appendChild(noteEl);
        host.appendChild(wrap);
      }
      return redraw(false);
    },
  });
  T.energy = { rentQuote: rentQuote, gramsFor: gramsFor };

  // ── Guild rank (v0.22 rank sales) ─────────────────────────────────────
  // A better rank in your guild — or admission to one that sells it — paid in
  // that guild's own token from your vault. The quote is the chain's own
  // arithmetic (mcp/guild_economy.rs); the writer re-quotes and refuses a
  // price above the one this card showed.
  function tokenAsset(q) {
    var i = (q && q.denom_info) || {};
    return { denom: q && q.denom, exponent: i.exponent, display_name: i.display_name, base_name: i.base_name };
  }
  T.register('rank', {
    label: 'Guild rank ticket', cadenceMs: 0,
    describe: function (p) { return 'Guild rank' + (p && p.id ? ' · ' + p.id : ''); },
    params: [{ key: 'id', label: 'Guild id', kind: 'id', kinds: [0], placeholder: 'your guild' }],
    render: function (host, p) {
      host.innerHTML = '';
      var quote = null;
      host.appendChild(ticket({
        cta: 'Buy',
        doneText: 'signed',
        fields: [
          { key: 'guild', label: 'Guild', kind: 'text', value: (p && p.id) || '', placeholder: 'your guild' },
          { key: 'rank', label: 'Rank', placeholder: '99' },
        ],
        preview: function (v) {
          quote = null;
          var r = parseInt(v.rank, 10);
          if (!(r > 0)) return null;
          return invoke('terminal_rank_quote', { guildId: v.guild || null, targetRank: r });
        },
        facts: function (q) {
          quote = q;
          var a = tokenAsset(q);
          return [
            [q.member ? 'rank' : 'join ' + q.guild_id + ' at', (q.member ? '#' + q.current_rank + ' → ' : '') + '#' + q.target_rank, null, 'live'],
            ['price', H.fmtAmountIn(a, q.price)],
            ['in your vault', H.fmtAmountIn(a, q.balance), null, 'muted'],
          ];
        },
        confirm: function () {
          if (!quote) return null;
          var a = tokenAsset(quote);
          return {
            title: quote.member ? 'Buy this rank?' : 'Join by purchase?', cta: 'Buy',
            rows: [
              ['Guild', quote.guild_id],
              ['Rank', (quote.member ? '#' + quote.current_rank + ' → ' : '') + '#' + quote.target_rank],
              ['Price', H.fmtAmountIn(a, quote.price) + ' from your vault'],
            ],
          };
        },
        submit: function () {
          if (!quote) return Promise.reject(new Error('enter a rank and wait for its price'));
          return invoke('terminal_rank_purchase', { guildId: quote.guild_id, targetRank: quote.target_rank, maxPrice: String(quote.price) });
        },
      }));
    },
  });

  // ── Found a guild: the staged plan ─────────────────────────────────────
  //
  // Six answers, everything else inferred (proposals/guild-founding-
  // experience.md §4): name, tag, members to be ready for, who may join,
  // where new players sign up, one line of pitch. The Review stage shows
  // what the chain will check, what founding does to YOU (power, rank,
  // replicants left behind), the power plan in members rather than mW, the
  // cost, and the steps. Found runs the steps in the background
  // (mcp/guild_founding.rs); each is saved as it lands, so a closed window
  // resumes. Once founded the card becomes the guild's setup checklist.
  var FD = { cards: {}, drafts: {}, listening: false };
  function fdWatch(ctx, host) {
    FD.cards[ctx.id] = host;
    if (FD.listening || !window.StructsEvents) return;
    FD.listening = true;
    window.StructsEvents.listen('guild-founding', function () {
      Object.keys(FD.cards).forEach(function (id) {
        var h = FD.cards[id];
        if (!h || !h.isConnected) { delete FD.cards[id]; return; }
        T.refresh(id, true);
      });
    });
  }
  var FOUND_STAGES = [
    { key: 'identity', label: 'Identity' }, { key: 'reactor', label: 'Reactor' },
    { key: 'substation', label: 'Substation' }, { key: 'joining', label: 'Joining' },
    { key: 'signup', label: 'Sign-up' }, { key: 'review', label: 'Review' },
  ];
  var JOIN_CHOICES = [
    { value: 'application', label: 'By request' }, { value: 'invite', label: 'Invite only' },
    { value: 'stake', label: 'Stake to join' }, { value: 'open', label: 'Open' },
  ];
  var JOIN_STATE = {
    application: 'players ask; you or an officer approve',
    invite: 'you add players by name',
    stake: 'anyone with enough Alpha infused joins at once',
    open: 'anyone joins at once; every join shares the power',
  };
  var FOUNDER_CHOICES = [{ value: 'you', label: 'You' }, { value: 'new', label: 'A new founder' }];
  var REACTOR_SORTS = [{ value: 'stake', label: 'Stake' }, { value: 'infusers', label: 'Infusers' }, { value: 'guilds', label: 'Guilds' }];
  var ACCESS_WORD = { owner: 'yours', grant: 'granted', rank: 'rank grant' };
  // Where an issue's fix lives: a stage of this card, or another card.
  var FIX_DOOR = {
    identity: 'Identity', reactor: 'Reactor', substation: 'Substation', joining: 'Joining', signup: 'Sign-up',
    vault: 'Wallet', transfer: 'Guild admin',
  };
  var STEP_MARK = { pending: '·', running: '…', done: '✓', skipped: '–', failed: '✕' };
  var alpha = function (u) { return H.fmtAlpha(Number(u) || 0); };
  var pct = function (x) { return (Math.round((Number(x) || 0) * 1000) / 10) + '%'; };

  // A reactor as one result row: the validator's name, its standing among
  // validators, and the cut it takes of every infusion.
  function reactorRow(r, picked, onPick) {
    var title = H.el('span');
    title.appendChild(document.createTextNode(r.moniker || r.id));
    title.appendChild(H.el('span', 'sui-text-hint', ' ' + r.id));
    var bits = [];
    if (r.jailed) bits.push('jailed');
    else bits.push(r.rank ? '#' + r.rank + ' · ' + pct(r.share) : 'not bonded');
    if (!r.jailed) bits.push(H.fmtInt(r.infusers || 0) + ' infusers');
    if (r.guilds && r.guilds.length) bits.push('guild ' + r.guilds.join(', '));
    var row = H.resultRow({
      icon: r.jailed ? 'sui-icon-energy-deactivated' : r.bonded ? 'sui-icon-energy' : 'sui-icon-energy-insufficient',
      title: title, subtitle: bits.join(' · '),
      chips: [H.el('span', 'sui-text-hint', alpha(Number(r.tokens) || 0)), H.badge(pct(r.commission))],
      onClick: r.jailed ? null : onPick,
    });
    row.classList.toggle('is-selected', !!picked);
    if (r.jailed) row.classList.add('is-disabled');
    row.title = 'validator fee ' + pct(r.validator_fee) + (r.website ? ' · ' + r.website : '');
    return row;
  }

  // A substation as one result row; `each` is the per-member share at the
  // member count being planned for, flagged when it is under one member's draw.
  function substationRow(o, p75, picked, onPick, byFounder) {
    var none = !(o.capacity_mw > 0), low = !none && o.each_mw < p75;
    var title = H.el('span');
    title.appendChild(document.createTextNode(o.id + (o.name ? ' ' + o.name : '')));
    var who = o.access === 'none' ? o.owner : ACCESS_WORD[o.access];
    title.appendChild(H.el('span', 'sui-text-hint', ' ' + who));
    var sub = [H.fmtWatts(o.capacity_mw), H.fmtInt(o.connections) + ' connected'];
    if (o.here) sub.push('you are here');
    if (o.deleting) sub.push('being deleted');
    var each = H.el('span', none ? 'sui-text-warning' : low ? 'sui-text-warning' : '', none ? 'no power' : H.fmtWatts(o.each_mw) + ' each');
    var usable = substationUsable(o, byFounder);
    var why = o.access === 'none' ? 'ask ' + o.owner : 'yours only';
    var row = H.resultRow({
      icon: none ? 'sui-icon-no-power' : low ? 'sui-icon-energy-insufficient' : 'sui-icon-energy',
      title: title, subtitle: sub.join(' · '),
      chips: [usable ? each : H.el('span', 'sui-text-hint', why)],
      onClick: usable ? onPick : null,
    });
    row.classList.toggle('is-selected', !!picked);
    if (!usable) row.classList.add('is-disabled');
    return row;
  }

  // A founder is handed only a substation the primary owns (the primary
  // grants it); founding yourself, any you can connect players to.
  function substationUsable(o, byFounder) {
    if (o.deleting) return false;
    return byFounder ? o.founder_ok === true || (o.founder_ok == null && o.access === 'owner') : o.access !== 'none';
  }

  // A row that opens a stage: the Review stage's reactor and substation.
  function pickedRow(icon, title, subtitle, chip, onClick) {
    return H.resultRow({ icon: icon, title: title, subtitle: subtitle, chips: chip ? [chip] : [], onClick: onClick });
  }

  function foundWizard(host, ctx) {
    var draft = FD.drafts[ctx.id] || (FD.drafts[ctx.id] = { stage: 'identity', sort: 'stake', c: { members: 5, policy: 'application', hosting: 'none', substation: '', founder: 'you' } });
    if (draft.stage === 'members') draft.stage = 'substation';
    var c = draft.c;
    var pv = draft.pv || null, timer = null, seq = 0;
    host.innerHTML = '';
    var top = H.el('div', 'tm-found');
    var left = H.el('div', 'tm-found-form');
    var right = H.el('div', 'tm-found-face');
    top.appendChild(left); top.appendChild(right);
    host.appendChild(H.navStrip(FOUND_STAGES, draft.stage, go));
    host.appendChild(top);
    var status = H.el('div', 'tm-found-status');
    host.appendChild(status);

    function go(k) { draft.stage = k; paint(); paintStatus(); }
    function set(k, v) { c[k] = v; ask(); }
    function text(label, key, placeholder) {
      var i = H.textBox(c[key] || '', placeholder || '', function () {});
      i.addEventListener('input', function () { set(key, i.value); });
      return H.field(label, i);
    }
    function ask() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var mine = ++seq;
        invoke('terminal_found_plan_preview', { choices: JSON.parse(JSON.stringify(c)) }).then(function (r) {
          if (mine !== seq) return;
          draft.pv = pv = r;
          paintFace(); paintStatus();
          if (draft.stage !== 'identity') paint(); else paintFounder();
        }).catch(function (e) { if (mine === seq) { status.innerHTML = ''; status.appendChild(H.stateBlock('error', String(e))); } });
      }, 350);
    }
    // Who founds, under the Founded-by choice. Its own box, so a preview can
    // refresh it without repainting (and unfocusing) the text fields.
    var founderBox = null;
    function paintFounder() {
      if (!founderBox) return;
      founderBox.innerHTML = '';
      var fn = pv && pv.founder && pv.founder.founder_new;
      if (c.founder !== 'new' || !fn) return;
      var who = H.el('div', 'tm-found-move');
      who.appendChild(H.fact('Founder', fn.name + ' · a new replicant'));
      who.appendChild(H.fact('Funded from your vault', alpha(fn.fund_ualpha)));
      var pr = pv.founder.primary || {};
      who.appendChild(H.fact('You stay', (pr.guild_id || 'no guild') + (pr.rank ? ' · #' + pr.rank : '') + (pr.substation ? ' · on ' + pr.substation : '')));
      founderBox.appendChild(who);
    }
    function paintFace() {
      right.innerHTML = '';
      var reads = [];
      if (pv && pv.power) reads.push({ value: H.fmtWatts(pv.power.share_full_mw), icon: 'sui-icon-energy', title: 'Power each member gets when full' });
      reads.push({ value: '1', icon: 'sui-icon-players', title: 'Members' });
      var t = pv && pv.treasury;
      right.appendChild(window.StructsGuildCard.card({
        id: (t && t.guild_id) || '0-?', name: c.name || null, tag: (pv && pv.choices && pv.choices.tag) || c.tag || null,
        logo: c.logo || null, readings: reads,
      }, {}));
      if (c.pitch) right.appendChild(H.el('div', 'fstat-l tm-found-pitch', c.pitch));
    }
    // Every problem, on every stage, with the door that fixes it. Older
    // previews carry only problems/warnings.
    function issues() {
      if (!pv) return [];
      if (pv.issues) return pv.issues;
      return (pv.problems || []).map(function (t) { return { level: 'block', text: t }; })
        .concat((pv.warnings || []).map(function (t) { return { level: 'warn', text: t }; }));
    }
    function paintStatus() {
      status.innerHTML = '';
      issues().forEach(function (it) {
        var line = H.el('div', 'tm-found-issue');
        line.appendChild(H.stateBlock(it.level === 'block' ? 'error' : 'warning', String(it.text)));
        var door = FIX_DOOR[it.fix];
        if (door && it.fix !== draft.stage) {
          var a = H.el('a', 'sui-screen-btn', door);
          a.href = 'javascript:void(0)';
          a.addEventListener('click', function () {
            if (it.fix === 'vault') add('wallet');
            else if (it.fix === 'transfer') add('guildadmin', { id: pv.founder && pv.founder.owns });
            else go(it.fix);
          });
          line.appendChild(a);
        }
        status.appendChild(line);
      });
    }
    function paint() {
      left.innerHTML = '';
      // The strip's active tab follows the stage.
      [].forEach.call(host.querySelectorAll('.sui-screen-nav-item'), function (a, i) {
        a.classList.toggle('sui-mod-active', FOUND_STAGES[i] && FOUND_STAGES[i].key === draft.stage);
      });
      var st = draft.stage;
      if (st === 'identity') {
        // No example values: SUI draws a placeholder almost like typed text,
        // and an example name reads as one already chosen. The tag's
        // placeholder IS the tag that will be used if left blank.
        left.appendChild(H.field('Founded by', H.selectBox(c.founder || 'you', FOUNDER_CHOICES, function (v) { set('founder', v); paintFounder(); })));
        founderBox = H.el('div');
        left.appendChild(founderBox);
        paintFounder();
        left.appendChild(text('Name', 'name', ''));
        left.appendChild(text('Tag', 'tag', (pv && pv.choices && pv.choices.tag) || ''));
        left.appendChild(text('Pitch', 'pitch', ''));
        left.appendChild(text('Logo URL', 'logo', 'https://…/logo.png'));
        left.appendChild(text('Description', 'description', ''));
      } else if (st === 'reactor') {
        paintReactors(left);
      } else if (st === 'substation') {
        paintSubstations(left);
      } else if (st === 'joining') {
        left.appendChild(H.field('Who may join', H.selectBox(c.policy, JOIN_CHOICES, function (v) { set('policy', v); paint(); })));
        left.appendChild(H.el('div', 'fstat-l', JOIN_STATE[c.policy] || ''));
        if (c.policy === 'stake') {
          var amt = H.textBox(c.stake_ualpha ? String(Number(c.stake_ualpha) / 1e6) : '', '2.3', function () {});
          amt.addEventListener('input', function () { var n = parseFloat(amt.value); set('stake_ualpha', isFinite(n) && n > 0 ? Math.round(n * 1e6) : 0); });
          left.appendChild(H.field('Alpha infused to join', amt));
          if (pv && pv.reactor) left.appendChild(H.fact('Lands on', pv.reactor.id + ' · ' + (pv.reactor.moniker || '')));
        }
      } else if (st === 'signup') {
        left.appendChild(H.field('New players sign up', H.selectBox(c.hosting, [
          { value: 'none', label: 'Not yet' }, { value: 'self', label: 'My own server' },
        ], function (v) { set('hosting', v); paint(); })));
        if (c.hosting === 'self') left.appendChild(text('guild.json URL', 'endpoint', 'https://my-guild.example/guild.json'));
        else left.appendChild(H.el('div', 'fstat-l', 'existing players join from their own client; set a URL any time'));
      } else {
        paintReview(left);
      }
    }

    function paintReactors(box) {
      if (!pv || !pv.reactors) { box.appendChild(H.stateBlock('loading', 'Reading reactors…')); return; }
      box.appendChild(H.field('Sort', H.selectBox(draft.sort, REACTOR_SORTS, function (v) { draft.sort = v; paint(); })));
      var live = pv.reactors.filter(function (r) { return !r.jailed; });
      var jailed = pv.reactors.filter(function (r) { return r.jailed; });
      if (draft.sort === 'infusers') live.sort(function (a, b) { return (b.infusers || 0) - (a.infusers || 0); });
      else if (draft.sort === 'guilds') live.sort(function (a, b) { return (b.guilds || []).length - (a.guilds || []).length; });
      var picked = pv.reactor && pv.reactor.id;
      var list = H.resultTable();
      list.classList.add('tm-pick');
      live.forEach(function (r) {
        list.appendChild(reactorRow(r, r.id === picked, function () { set('reactor', r.id); }));
      });
      box.appendChild(list);
      if (jailed.length) box.appendChild(H.el('div', 'fstat-l', H.fmtInt(jailed.length) + ' jailed · ' + jailed.map(function (r) { return r.id; }).join(' · ')));
      var r = pv.reactor;
      if (r) {
        var d = H.el('div', 'tm-found-move');
        cap(d, (r.moniker || r.id) + ' · ' + r.id);
        d.appendChild(H.fact('Infusion cut', pct(r.commission) + ' · you keep ' + pct(1 - (Number(r.commission) || 0))));
        d.appendChild(H.fact('Validator fee', pct(r.validator_fee)));
        d.appendChild(H.fact('Bonded stake', alpha(Number(r.tokens) || 0) + (r.rank ? ' · #' + r.rank + ' · ' + pct(r.share) : '')));
        d.appendChild(H.fact('Primary for', r.guilds && r.guilds.length ? r.guilds.join(', ') : 'no guild'));
        if (r.owner) d.appendChild(H.fact('Owner', r.owner));
        if (r.website) d.appendChild(H.fact('Site', r.website));
        d.appendChild(H.fact('Stake to join', 'infusions move here'));
        box.appendChild(d);
      }
    }

    function paintSubstations(box) {
      var choices = ((pv && pv.power && pv.power.member_choices) || [5, 10, 25, 50]).map(function (n) { return { value: String(n), label: String(n) }; });
      box.appendChild(H.field('Ready for', H.selectBox(String(c.members), choices, function (v) { set('members', Number(v)); })));
      if (!pv || !pv.substation) { box.appendChild(H.stateBlock('loading', 'Reading substations…')); return; }
      var p75 = pv.power.p75_draw_mw, routes = pv.power.routes || {};
      var choice = pv.substation.choice, route = pv.power.route;
      var key = choice === 'none' ? 'none' : /^4-/.test(choice) ? choice : route === 'treasury' ? 'new-guild' : 'new-you';
      var spare = pv.founder ? pv.founder.spare_mw : 0;

      cap(box, 'Build one');
      var build = H.resultTable();
      build.classList.add('tm-pick');
      [['new-you', 'personal', 'New · yours', 'from your capacity · before founding'],
       ['new-guild', 'treasury', 'New · the guild’s', 'guild stake ' + alpha((routes.treasury || {}).stake_ualpha) + ' · after founding']].forEach(function (b) {
        var rt = routes[b[1]] || {};
        var row = H.resultRow({
          icon: b[1] === 'treasury' ? 'icon-guild' : 'sui-icon-energy',
          title: b[2], subtitle: b[3] + ' · ' + H.fmtWatts(rt.allocation_mw) + ' raw',
          chips: [H.el('span', '', H.fmtWatts(rt.each_mw) + ' each')],
          onClick: function () { c.substation = 'new'; set('power', b[1]); },
        });
        row.classList.toggle('is-selected', key === b[0]);
        build.appendChild(row);
      });
      box.appendChild(build);

      var byFounder = c.founder === 'new';
      var opts = pv.substation.options || [];
      var usable = opts.filter(function (o) { return substationUsable(o, byFounder); });
      var locked = opts.filter(function (o) { return !substationUsable(o, byFounder); });
      cap(box, (byFounder ? 'Yours · handed to the founder · ' : 'Yours or granted · ') + usable.length);
      if (usable.length) {
        var mine = H.resultTable();
        mine.classList.add('tm-pick');
        usable.forEach(function (o) { mine.appendChild(substationRow(o, p75, key === o.id, function () { set('substation', o.id); }, byFounder)); });
        box.appendChild(mine);
      } else {
        box.appendChild(H.el('div', 'fstat-l', byFounder ? 'no substation of yours to hand over' : 'no substation you can connect players to'));
      }
      if (locked.length) {
        cap(box, (byFounder ? 'Not yours · ' : 'No connect grant · ') + locked.length);
        var shut = H.resultTable();
        shut.classList.add('tm-pick');
        locked.slice(0, 5).forEach(function (o) { shut.appendChild(substationRow(o, p75, false, null, byFounder)); });
        box.appendChild(shut);
      }
      var none = H.resultTable();
      none.classList.add('tm-pick');
      var nr = H.resultRow({ icon: 'sui-icon-no-power', title: 'None · set later', subtitle: 'joiners get no connection', onClick: function () { set('substation', 'none'); } });
      nr.classList.toggle('is-selected', key === 'none');
      none.appendChild(nr);
      box.appendChild(none);

      var f = pv.founder || {};
      var d = H.el('div', 'tm-found-move');
      cap(d, 'At ' + c.members + ' members');
      d.appendChild(H.fact('Each member', H.fmtWatts(pv.power.share_full_mw)));
      d.appendChild(H.fact('A member draws', H.fmtWatts(p75) + ' (p75)'));
      if (route === 'personal' && !byFounder) d.appendChild(H.fact('From your capacity', H.fmtWatts(pv.power.allocation_mw) + ' of ' + H.fmtWatts(spare) + ' spare'));
      if (route === 'personal' && byFounder) d.appendChild(H.fact('The founder stakes', alpha(pv.power.infuse_ualpha) + ' for ' + H.fmtWatts(pv.power.allocation_mw)));
      if (byFounder) {
        d.appendChild(H.fact('The founder', 'joins on founding → ' + (f.substation_after === 'new' ? 'the new one' : f.substation_after || 'none')));
        d.appendChild(H.fact('You stay on', (f.primary && f.primary.substation) || 'none'));
      } else {
        d.appendChild(H.fact('You move', (f.substation_now || 'none') + ' → ' + (f.substation_after === 'new' ? 'the new one' : f.substation_after || 'none')));
      }
      box.appendChild(d);
    }

    function paintReview(box) {
      if (!pv) { box.appendChild(H.stateBlock('loading', 'Checking…')); return; }
      var f = pv.founder || {}, r = pv.reactor, cost = pv.cost || {}, t = pv.treasury || {}, pw = pv.power || {};
      var picks = H.resultTable();
      picks.classList.add('tm-pick');
      picks.appendChild(r
        ? pickedRow('sui-icon-energy', (r.moniker || r.id) + ' · ' + r.id, (r.rank ? '#' + r.rank + ' · ' + pct(r.share) + ' · ' : '') + H.fmtInt(r.infusers || 0) + ' infusers', H.badge(pct(r.commission)), function () { go('reactor'); })
        : pickedRow('sui-icon-energy-deactivated', 'No reactor', 'pick one', null, function () { go('reactor'); }));
      var sc = pv.substation || {}, so = sc.picked;
      var subTitle = so ? so.id + ' · ' + (ACCESS_WORD[so.access] || so.owner)
        : sc.choice === 'none' ? 'No entry substation'
        : pw.route === 'treasury' ? 'New · the guild’s' : 'New · yours';
      var subSub = so ? H.fmtWatts(so.capacity_mw) + ' · ' + H.fmtInt(so.connections) + ' connected'
        : sc.choice === 'none' ? 'set later' : H.fmtWatts(pw.allocation_mw) + ' raw';
      var low = !(pw.share_full_mw >= pw.p75_draw_mw);
      picks.appendChild(pickedRow(low ? 'sui-icon-energy-insufficient' : 'sui-icon-energy', subTitle, subSub,
        H.el('span', low ? 'sui-text-warning' : '', H.fmtWatts(pw.share_full_mw) + ' each at ' + c.members), function () { go('substation'); }));
      box.appendChild(picks);

      var money = H.el('div', 'tm-found-move');
      cap(money, 'Cost');
      money.appendChild(H.fact('Founding', alpha(cost.founding_ualpha) + ' · ' + alpha(cost.burned_ualpha) + ' burned · ' + alpha(cost.collateral_ualpha) + ' backs the guild token'));
      if (Number(cost.infuse_ualpha) > 0) money.appendChild(H.fact(pw.route === 'treasury' ? 'Guild stake' : 'Stake', alpha(cost.infuse_ualpha) + ' · recoverable'));
      money.appendChild(H.fact('Network fee', 'priced · paid when signing'));
      var vault = Number(f.vault_ualpha) || 0, total = Number(cost.total_ualpha) || 0;
      money.appendChild(H.fact('Your vault', alpha(vault) + ' → ' + alpha(Math.max(0, vault - total))));
      box.appendChild(money);

      var bank = H.el('div', 'tm-found-move');
      cap(bank, 'Treasury of ' + (t.guild_id || 'the guild') + ' at founding');
      bank.appendChild(H.fact('Guild vault', '1 guild.' + (t.guild_id || '?')));
      bank.appendChild(H.fact('Collateral', alpha(t.collateral_ualpha) + ' behind 1 token'));
      bank.appendChild(H.fact('Bank fees', '0% in · 0% out'));
      var gp = H.el('span', Number(t.capacity_mw) > 0 ? '' : 'sui-text-warning', Number(t.capacity_mw) > 0 ? H.fmtWatts(t.capacity_mw) + ' once staked' : '0 W');
      bank.appendChild(H.fact('Guild power', gp));
      bank.appendChild(H.fact('Join minimum', '0 until the policy step · entry rank ' + (t.entry_rank || 101)));
      box.appendChild(bank);

      if (f.by_founder) {
        var fn = f.founder_new || {}, pr = f.primary || {};
        var fd = H.el('div', 'tm-found-move');
        cap(fd, 'Founder');
        fd.appendChild(H.fact('Who', (fn.name || 'a new replicant') + ' · owns ' + (t.guild_id || 'the guild') + ' · #1'));
        fd.appendChild(H.fact('Funded', alpha(fn.fund_ualpha) + ' from your vault · never swept'));
        if (fn.grant_substation) fd.appendChild(H.fact('Granted', 'connect on ' + fn.grant_substation));
        fd.appendChild(H.fact('Lands on', f.substation_after === 'new' ? 'the new substation' : (f.substation_after || 'no substation')));
        box.appendChild(fd);
        var me = H.el('div', 'tm-found-move');
        cap(me, 'You');
        me.appendChild(H.fact('Guild', (pr.guild_id || 'none') + (pr.rank ? ' · #' + pr.rank : '') + ' · stays'));
        me.appendChild(H.fact('Substation', (pr.substation || 'none') + ' · stays'));
        me.appendChild(H.fact('Controls', 'every guild permission on ' + (t.guild_id || 'the guild') + ', granted by the founder'));
        box.appendChild(me);
      }
      var you = H.el('div', 'tm-found-move');
      cap(you, 'You');
      you.appendChild(H.fact('Guild', (f.guild_id || 'none') + (f.rank ? ' · #' + f.rank : '') + ' → ' + (t.guild_id || 'new guild') + ' · #1'));
      var after = f.substation_after === 'new' ? 'the new one' : (f.substation_after || 'none');
      you.appendChild(H.fact('Substation', (f.substation_now || 'none') + ' → ' + after));
      var share = H.el('span');
      share.appendChild(document.createTextNode(H.fmtWatts(f.share_now_mw) + ' → '));
      share.appendChild(H.el('span', f.share_after_mw < f.draw_mw ? 'sui-text-warning' : '', H.fmtWatts(f.share_after_mw)));
      you.appendChild(H.fact('Connection', share));
      you.appendChild(H.fact('You draw', H.fmtWatts(f.draw_mw) + (f.spare_mw > 0 ? ' · ' + H.fmtWatts(f.spare_mw) + ' own spare' : '')));
      you.appendChild(H.fact('Status', H.el('span', f.online_after ? '' : 'sui-text-warning', f.online_after ? 'online' : 'offline')));
      if (f.unpowered_steps) you.appendChild(H.fact('No substation', 'for ' + f.unpowered_steps + ' steps after founding'));
      if (f.replicants_stay) you.appendChild(H.fact('Replicants', H.fmtInt(f.replicants_stay) + ' stay in ' + (f.guild_id || 'their guild')));
      // A founder founds instead: you are drawn above, staying put.
      if (!f.by_founder) box.appendChild(you);

      var steps = H.resultTable();
      (pv.steps || []).forEach(function (s, i) { steps.appendChild(H.resultRow({ title: (i + 1) + ' · ' + s.label })); });
      box.appendChild(steps);
      var ok = pv.ok === true;
      var btn = H.el('a', 'sui-screen-btn sui-mod-primary' + (ok ? '' : ' sui-mod-disabled'), 'Found · ' + alpha(total));
      btn.href = 'javascript:void(0)';
      btn.addEventListener('click', function () {
        if (!ok) return;
        // Never sign a preview older than the answers: a change made inside
        // the debounce would otherwise found the guild as it was a moment ago.
        clearTimeout(timer);
        var mine = ++seq;
        invoke('terminal_found_plan_preview', { choices: JSON.parse(JSON.stringify(c)) }).then(function (res) {
          if (mine !== seq) return;
          draft.pv = pv = res;
          if (res.ok !== true) { paint(); paintStatus(); return; }
          confirmFound(res);
        }).catch(function (e) { status.innerHTML = ''; status.appendChild(H.stateBlock('error', String(e))); });
      });
      var row = H.el('div', 'tm-doors-row');
      row.appendChild(btn);
      box.appendChild(row);
    }
    function confirmFound(fresh) {
      var cost = fresh.cost || {}, r = fresh.reactor || {}, sc = fresh.substation || {};
      var body = H.el('div');
      body.appendChild(H.fact('Guild', (fresh.choices.tag ? '[' + fresh.choices.tag + '] ' : '') + fresh.choices.name + ' · ' + ((fresh.treasury || {}).guild_id || '')));
      var ff = fresh.founder || {};
      body.appendChild(H.fact('Founded by', ff.by_founder ? (ff.founder_new || {}).name + ' · a new founder; you stay in ' + ((ff.primary || {}).guild_id || 'your guild') : 'you'));
      body.appendChild(H.fact('Reactor', r.id + ' · ' + (r.moniker || '')));
      body.appendChild(H.fact('Entry substation', sc.picked ? sc.picked.id : sc.choice === 'none' ? 'none' : 'a new one'));
      body.appendChild(H.fact('Ready for', String(fresh.choices.members) + ' members'));
      body.appendChild(H.fact('From your vault', alpha(cost.total_ualpha) + ' · ' + alpha(cost.burned_ualpha) + ' burned'));
      body.appendChild(H.fact('Steps', String((fresh.steps || []).length)));
      H.confirmModal('Found ' + fresh.choices.name + '?', body, 'Found', function () {
        invoke('terminal_found_plan_start', { choices: fresh.choices }).then(function () {
          delete FD.drafts[ctx.id];
          T.refresh(ctx.id, true);
        }).catch(function (e) { status.innerHTML = ''; status.appendChild(H.stateBlock('error', String(e))); });
      });
    }
    paint(); paintFace(); paintStatus();
    if (!pv) ask();
  }

  function foundProgress(host, ctx, d) {
    var st = d.state || {};
    host.innerHTML = '';
    host.appendChild(tiles([
      ['guild', st.guild_id || '—', null, st.guild_id ? 'ok' : 'muted'],
      ['name', (st.choices && st.choices.name) || '—'],
      ['state', d.running ? 'founding' : 'paused', null, d.running ? 'live' : 'muted'],
    ]));
    var t = H.resultTable();
    (st.steps || []).forEach(function (s) {
      t.appendChild(H.resultRow({
        title: (STEP_MARK[s.status] || '·') + ' ' + s.label,
        subtitle: s.status === 'failed' ? s.error : (s.tx ? 'tx ' + s.tx : s.status),
      }));
    });
    host.appendChild(t);
    if (!d.running) {
      host.appendChild(doorRow([{ label: 'Resume', primary: true, onClick: function () {
        invoke('terminal_found_plan_start', {}).then(function () { T.refresh(ctx.id, true); })
          .catch(function (e) { Board.stamp && Board.stamp('resume: ' + e); });
      } }]));
    }
  }

  function foundSetup(host, ctx, d) {
    var st = d.state || {}, c = st.choices || {}, gid = st.guild_id;
    host.innerHTML = '';
    host.appendChild(window.StructsGuildCard.card({ id: gid, name: c.name, tag: c.tag, logo: c.logo || null, readings: [] }, {
      onClick: function () { add('guild', { id: gid }); },
    }));
    var rows = H.resultTable();
    var line = function (title, sub, open) { rows.appendChild(H.resultRow({ title: title, subtitle: sub, onClick: open })); };
    line('Joining · ' + ((JOIN_CHOICES.filter(function (j) { return j.value === c.policy; })[0] || {}).label || c.policy), JOIN_STATE[c.policy] || '', function () { add('guildset', { id: gid }); });
    line('Power · ready for ' + (c.members || '?'), 'entry substation ' + (st.substation_id || '—') + (st.route === 'treasury' ? ' · owned by the guild' : ''), function () { add('energy'); });
    if (st.founder_player) line('Founder · ' + st.founder_player, 'owns ' + gid + '; you hold its controls', function () { add('player', { id: st.founder_player }); });
    line('Members', 'requests, invites and the roster', function () { add('members', { id: gid }); });
    line('Invite players', 'by player id', function () { add('guildmember', { id: gid }); });
    line('Officers and grants', 'who can approve, invite and remove', function () { add('guildadmin', { id: gid }); });
    host.appendChild(rows);

    cap(host, 'Sign-up');
    var signup = H.el('div', 'tm-found-signup');
    host.appendChild(signup);
    if (c.hosting === 'self' && c.endpoint) {
      signup.appendChild(H.fact('guild.json', c.endpoint));
      var api = H.textBox('', 'https://…/api/', function () {}), grass = H.textBox('', 'wss://…/grass', function () {});
      signup.appendChild(H.field('Guild API', api));
      signup.appendChild(H.field('GRASS websocket', grass));
      var out = H.el('pre', 'tm-found-json');
      var note = H.el('div', 'fstat-l');
      signup.appendChild(doorRow([
        { label: 'Write guild.json', primary: true, onClick: function () {
          invoke('terminal_found_guildjson', { guildId: gid, services: { guild_api: api.value.trim(), grass_nats_websocket: grass.value.trim() } }).then(function (r) {
            out.textContent = r.text;
            note.textContent = r.valid ? 'valid · copied' : 'not yet valid: ' + (r.why || '');
            note.className = 'fstat-l' + (r.valid ? '' : ' sui-text-warning');
            if (navigator.clipboard && r.text) navigator.clipboard.writeText(r.text).catch(function () {});
          });
        } },
        { label: 'Check the URL', onClick: function () {
          invoke('terminal_found_check_endpoint', { guildId: gid, endpoint: c.endpoint }).then(function (r) {
            note.textContent = r.ok ? 'live · ' + (r.name || gid) + ' · Guild API and GRASS found' : 'not live: ' + (r.why || '');
            note.className = 'fstat-l' + (r.ok ? '' : ' sui-text-warning');
          });
        } },
      ]));
      signup.appendChild(note);
      signup.appendChild(out);
    } else {
      signup.appendChild(H.el('div', 'fstat-l', 'no sign-up site'));
      signup.appendChild(doorRow([{ label: 'Set a guild.json URL', onClick: function () { add('guildset', { id: gid }); } }]));
    }
  }

  T.register('found', {
    label: 'Found a guild', defaultWidth: 2, cadenceMs: 0,
    describe: function () { return 'Found a guild'; },
    render: function (host, p, ctx) {
      fdWatch(ctx, host);
      return invoke('terminal_found_plan_get').then(function (d) {
        var st = d && d.state;
        var steps = (st && st.steps) || [];
        var started = steps.some(function (s) { return s.status !== 'pending'; });
        var finished = steps.length && steps.every(function (s) { return s.status === 'done' || s.status === 'skipped'; });
        if (st && finished) return foundSetup(host, ctx, d);
        if (st && (started || d.running)) return foundProgress(host, ctx, d);
        return foundWizard(host, ctx);
      }).catch(function (e) { fail(host, 'found', e); });
    },
  });

  // ── Guild management (v0.22) ──────────────────────────────────────────
  // Settings, who holds which grant, rank grants (v0.22: a rank carrying
  // admin no longer makes anyone an admin), pending invites and requests,
  // and your own standing. Every change is one chain message, previewed by
  // mcp/guild_admin.rs and re-checked there before it is signed.
  var BYPASS = [{ value: 'closed', label: 'nobody' }, { value: 'permissioned', label: 'granted players' }, { value: 'member', label: 'any member' }];
  function guildPreview(guildId, action, args) {
    return invoke('terminal_guild_admin_preview', { guildId: guildId || null, action: action, args: args })
      .then(function (r) { return r && r.ok === false ? { ok: false, refusal: (r.problems || []).join('; '), warnings: r.warnings } : r; });
  }
  function confirmRows(pv) {
    var body = H.el('div');
    body.appendChild(H.fact('Guild', pv.guild_id || pv.provider_id || ''));
    body.appendChild(H.fact('Change', pv.summary));
    // A join moves power: the joiner's own share, or every member's.
    var im = pv.impact;
    if (im && im.share_now_mw != null) {
      var after = H.el('span');
      after.appendChild(document.createTextNode(H.fmtWatts(im.share_now_mw) + ' → '));
      var low = im.online_after === false;
      after.appendChild(H.el('span', low ? 'sui-text-warning' : '', (im.share_after_mw == null ? 'Unavailable' : H.fmtWatts(im.share_after_mw)) + (low ? ' · offline' : '')));
      body.appendChild(H.fact(im.draw_mw != null ? 'Your share' : 'Share each', after));
      if (im.draw_mw != null) body.appendChild(H.fact('You draw', H.fmtWatts(im.draw_mw)));
    }
    (pv.warnings || []).forEach(function (w) { body.appendChild(H.stateBlock('warning', String(w))); });
    return body;
  }
  // A one-press change from a row (approve, decline…): preview, confirm, sign.
  function guildDoor(guildId, action, args, ctx) {
    guildPreview(guildId, action, args).then(function (pv) {
      if (!pv || pv.ok === false) { Board.stamp && Board.stamp(action + ': ' + ((pv && pv.refusal) || 'refused')); return; }
      H.confirmModal(pv.summary + '?', confirmRows(pv), 'Sign', function () {
        invoke('terminal_guild_admin', { guildId: guildId || null, action: action, args: args })
          .then(function () { Board.stamp && Board.stamp(pv.summary); T.refresh(ctx.id, true); })
          .catch(function (e) { Board.stamp && Board.stamp(action + ': ' + e); });
      });
    }).catch(function (e) { Board.stamp && Board.stamp(action + ': ' + e); });
  }
  // The guild card (board-terminal.js) offers the same one-press doors.
  T.guildDoor = guildDoor;
  var ADMIN_LABELS = { 'names and pictures': 'UGC', 'token burn': 'burn', 'token mint': 'mint', 'entry substation': 'entry sub', 'join rules': 'join rules' };
  var shortBits = function (labels) {
    return (labels || []).filter(function (l) { return !/^hash /.test(l); }).map(function (l) { return ADMIN_LABELS[l] || l; }).join(' · ') || '—';
  };

  T.register('guildadmin', {
    label: 'Guild admin', cadenceMs: 30000,
    describe: function (p) { return 'Guild admin' + (p && p.id ? ' · ' + p.id : ''); },
    params: [{ key: 'id', label: 'Guild id', kind: 'id', kinds: [0], placeholder: 'your guild' }],
    render: function (host, p, ctx) {
      return invoke('terminal_guild_admin_overview', { guildId: (p && p.id) || null }).then(function (d) {
        host.innerHTML = '';
        var me = d.me || {};
        var sale = d.rank_sale || {};
        var selling = Number(sale.minimum_rank) > 0;
        cap(host, (d.name || d.guild_id) + ' · owner ' + d.owner);
        host.appendChild(tiles([
          ['members', d.member_count == null ? '—' : H.fmtInt(d.member_count), 'sui-icon-players', d.member_count == null ? 'muted' : null],
          ['entry rank', '#' + d.entry_rank],
          ['join stake', H.fmtAlpha(Number(d.join_minimum) || 0), 'sui-icon-alpha-matter'],
          ['rank sales', selling ? 'to #' + sale.minimum_rank : 'off', null, selling ? 'live' : 'muted'],
          ['you', me.owner ? 'owner' : me.admin ? 'admin' : me.member ? 'member #' + me.rank : 'not a member', null, me.admin ? 'ok' : 'muted'],
        ]));

        var pending = d.pending || [];
        if (pending.length) {
          cap(host, 'Waiting');
          pending.forEach(function (a) {
            var invite = a.kind === 'invite';
            var line = (invite ? 'Invite: ' : 'Request: ') + a.player_id + (a.mine ? ' (you)' : '') + ' → ' + a.guild_id;
            host.appendChild(H.el('div', 'fstat-l', line));
            var doors = [];
            if (a.mine && invite) {
              doors.push({ label: 'Accept', primary: true, onClick: function () { guildDoor(a.guild_id, 'accept_invite', {}, ctx); } });
              doors.push({ label: 'Decline', onClick: function () { guildDoor(a.guild_id, 'decline_invite', {}, ctx); } });
            } else if (a.mine) {
              doors.push({ label: 'Withdraw', onClick: function () { guildDoor(a.guild_id, 'request_revoke', {}, ctx); } });
            } else if (invite) {
              doors.push({ label: 'Withdraw invite', onClick: function () { guildDoor(a.guild_id, 'invite_revoke', { player: a.player_id }, ctx); } });
            } else {
              doors.push({ label: 'Admit', primary: true, onClick: function () { guildDoor(a.guild_id, 'approve', { player: a.player_id }, ctx); } });
              doors.push({ label: 'Turn down', onClick: function () { guildDoor(a.guild_id, 'deny', { player: a.player_id }, ctx); } });
            }
            host.appendChild(doorRow(doors));
          });
        }

        cap(host, 'Direct grants');
        var table = H.resultTable();
        (d.grants || []).forEach(function (g) {
          table.appendChild(H.resultRow({
            title: g.player_id + (g.owner ? ' · owner' : g.admin ? ' · admin' : ''),
            subtitle: shortBits(g.labels),
            onClick: function () { add('player', { id: g.player_id }); },
          }));
        });
        if (!(d.grants || []).length) table.appendChild(H.resultRow({ title: 'none' }));
        host.appendChild(table);

        if ((d.rank_grants || []).length) {
          cap(host, 'Rank grants');
          var rt = H.resultTable();
          d.rank_grants.forEach(function (r) {
            rt.appendChild(H.resultRow({
              title: '#' + r.rank + ' and better',
              subtitle: shortBits(r.labels) + (r.stale_admin ? ' · admin no longer applies' : ''),
            }));
          });
          host.appendChild(rt);
        }

        var doors = [];
        if (me.member) {
          doors.push({ label: 'Members', primary: true, onClick: function () { add('guildmember', { id: d.guild_id }); } });
          doors.push({ label: 'Settings', onClick: function () { add('guildset', { id: d.guild_id }); } });
        } else {
          // The guild card holds the way in, as the guild's policy offers it.
          doors.push({ label: 'Join', primary: true, onClick: function () { add('guild', { id: d.guild_id }); } });
        }
        doors.push({ label: 'Buy a rank', onClick: function () { add('rank', { id: d.guild_id }); } });
        host.appendChild(doorRow(doors));
      }).catch(function (e) { fail(host, 'Guild admin', e); });
    },
  });

  // Invite, admit, remove, re-rank, and grant or take admin.
  var MEMBER_ACTIONS = [
    { value: 'invite', label: 'Invite' }, { value: 'approve', label: 'Admit a request' },
    { value: 'deny', label: 'Turn down a request' }, { value: 'invite_revoke', label: 'Withdraw an invite' },
    { value: 'set_rank', label: 'Change rank' }, { value: 'grant_admin', label: 'Make admin' },
    { value: 'revoke_admin', label: 'Remove admin' }, { value: 'kick', label: 'Remove from guild' },
  ];
  T.register('guildmember', {
    label: 'Guild member ticket', cadenceMs: 0,
    describe: function (p) { return 'Guild members' + (p && p.id ? ' · ' + p.id : ''); },
    params: [{ key: 'id', label: 'Guild id', kind: 'id', kinds: [0], placeholder: 'your guild' }],
    render: function (host, p) {
      host.innerHTML = '';
      var pv = null;
      var guild = (p && p.id) || null;
      var argsOf = function (v) { return { player: v.player, rank: v.rank, substation: v.sub }; };
      host.appendChild(ticket({
        cta: 'Sign',
        doneText: 'signed',
        fields: function (v) {
          var f = [
            { key: 'action', label: 'Do', kind: 'choice', options: MEMBER_ACTIONS, value: v.action || 'invite' },
            { key: 'player', label: 'Player', kind: 'text', placeholder: '1-42' },
          ];
          var a = v.action || 'invite';
          if (a === 'set_rank') f.push({ key: 'rank', label: 'Rank', placeholder: '50' });
          if (a === 'invite' || a === 'approve') f.push({ key: 'sub', label: 'Substation', kind: 'text', placeholder: 'entry substation' });
          return f;
        },
        preview: function (v) {
          pv = null;
          if (!v.player) return null;
          return guildPreview(guild, v.action || 'invite', argsOf(v));
        },
        facts: function (r) { pv = r; return [['change', r.summary, null, 'live']]; },
        confirm: function () { return pv ? { title: pv.summary + '?', cta: 'Sign', rows: [['Guild', pv.guild_id], ['Message', pv.message]] } : null; },
        submit: function (v) {
          if (!pv) return Promise.reject(new Error('fill in the player and wait for the check'));
          return invoke('terminal_guild_admin', { guildId: guild, action: v.action || 'invite', args: argsOf(v) });
        },
      }));
    },
  });

  // The guild's own settings, one at a time.
  var SETTINGS = [
    { value: 'rank_sale', label: 'Rank sales' }, { value: 'entry_rank', label: 'Entry rank' },
    { value: 'entry_substation', label: 'Entry substation' }, { value: 'join_minimum', label: 'Stake to join' },
    { value: 'bypass_request', label: 'Waive stake on request' }, { value: 'bypass_invite', label: 'Waive stake on invite' },
    { value: 'convert_in_fee', label: 'Fee into the token' }, { value: 'convert_out_fee', label: 'Fee out of the token' },
    { value: 'name', label: 'Name' }, { value: 'endpoint', label: 'Endpoint' },
  ];
  function settingFields(a) {
    switch (a) {
      case 'rank_sale': return [
        { key: 'minimum_rank', label: 'Best rank sold', placeholder: '0 = off' },
        { key: 'base', label: 'First step (base units)', placeholder: '10000000' },
        { key: 'step', label: 'Each next step adds', placeholder: '5000000' },
        { key: 'join_enabled', label: 'Non-members may buy in', kind: 'choice', options: [{ value: 'false', label: 'no' }, { value: 'true', label: 'yes' }] },
      ];
      case 'entry_rank': return [{ key: 'rank', label: 'Rank', placeholder: '101' }];
      case 'entry_substation': return [{ key: 'substation', label: 'Substation', kind: 'text', placeholder: '4-1' }];
      case 'join_minimum': return [{ key: 'amount', label: 'Infused (ualpha)', placeholder: '0' }];
      case 'bypass_request': case 'bypass_invite': return [{ key: 'level', label: 'Who may waive', kind: 'choice', options: BYPASS }];
      case 'convert_in_fee': case 'convert_out_fee': return [{ key: 'fee', label: 'Fee (0.05 = 5%)', inputmode: 'decimal', placeholder: '0.05' }];
      case 'name': return [{ key: 'name', label: 'Name', kind: 'text', inputmode: 'text' }];
      case 'endpoint': return [{ key: 'endpoint', label: 'Endpoint', kind: 'text', inputmode: 'url', placeholder: 'https://…/guild.json' }];
    }
    return [];
  }
  T.register('guildset', {
    label: 'Guild settings ticket', cadenceMs: 0,
    describe: function (p) { return 'Guild settings' + (p && p.id ? ' · ' + p.id : ''); },
    params: [{ key: 'id', label: 'Guild id', kind: 'id', kinds: [0], placeholder: 'your guild' }],
    render: function (host, p) {
      host.innerHTML = '';
      var pv = null;
      var guild = (p && p.id) || null;
      var argsOf = function (v) { var a = {}; Object.keys(v).forEach(function (k) { if (k !== 'setting') a[k] = v[k]; }); return a; };
      host.appendChild(ticket({
        cta: 'Sign',
        doneText: 'signed',
        fields: function (v) {
          var a = v.setting || 'rank_sale';
          return [{ key: 'setting', label: 'Setting', kind: 'choice', options: SETTINGS, value: a }].concat(settingFields(a));
        },
        preview: function (v) {
          pv = null;
          var a = v.setting || 'rank_sale';
          var need = settingFields(a).filter(function (f) { return f.kind !== 'choice' && f.key !== 'base' && f.key !== 'step'; });
          if (need.some(function (f) { return !v[f.key]; })) return null;
          return guildPreview(guild, a, argsOf(v));
        },
        facts: function (r) { pv = r; return [['change', r.summary, null, 'live']]; },
        confirm: function () { return pv ? { title: pv.summary + '?', cta: 'Sign', rows: [['Guild', pv.guild_id], ['Message', pv.message]] } : null; },
        submit: function (v) {
          if (!pv) return Promise.reject(new Error('fill in the setting and wait for the check'));
          return invoke('terminal_guild_admin', { guildId: guild, action: v.setting || 'rank_sale', args: argsOf(v) });
        },
      }));
    },
  });

  // ── Selling energy (v0.22) ────────────────────────────────────────────
  // The providers you own: terms, both pools, who is buying. Collect sends
  // the earnings pool (after settling everything earned so far) to your
  // vault; mcp/providers.rs previews and re-checks every change.
  var coinsText = function (coins) {
    return (coins || []).length ? coins.map(function (c) { return H.denomQty(Number(c.amount), c.denom) + ' ' + H.denomName(c.denom); }).join(' · ') : 'empty';
  };
  var POLICY = { openMarket: 'anyone', guildMarket: 'granted players', closedMarket: 'nobody new' };
  function providerDoor(id, action, args, ctx) {
    invoke('terminal_provider_preview', { providerId: id, action: action, args: args }).then(function (pv) {
      if (!pv || pv.ok === false) { Board.stamp && Board.stamp(action + ': ' + ((pv && pv.problems) || []).join('; ')); return; }
      var body = confirmRows(pv);
      body.appendChild(H.fact('Earnings now', coinsText(pv.earnings)));
      H.confirmModal(pv.summary + '?', body, action === 'delete' ? 'Delete' : 'Sign', function () {
        invoke('terminal_provider_action', { providerId: id, action: action, args: args })
          .then(function () { Board.stamp && Board.stamp(pv.summary); T.refresh(ctx.id, true); })
          .catch(function (e) { Board.stamp && Board.stamp(action + ': ' + e); });
      });
    }).catch(function (e) { Board.stamp && Board.stamp(action + ': ' + e); });
  }
  T.register('providers', {
    label: 'Providers', cadenceMs: 30000,
    describe: function () { return 'Providers'; },
    render: function (host, p, ctx) {
      return invoke('terminal_providers').then(function (d) {
        host.innerHTML = '';
        var list = (d && d.providers) || [];
        if (!list.length) { host.appendChild(H.stateBlock('info', 'You own no providers.')); return; }
        list.forEach(function (pr) {
          cap(host, pr.id + ' · ' + pr.substation_id + (pr.guild_owned ? ' · guild' : '') + (pr.substation_closing ? ' · substation closing' : ''));
          host.appendChild(tiles([
            ['sells to', POLICY[pr.access] || pr.access, null, pr.access === 'closedMarket' ? 'muted' : null],
            ['rate', H.denomQty(Number((pr.rate || {}).amount) || 0, (pr.rate || {}).denom) + ' / mW·block'],
            ['sold', Array.isArray(pr.agreements) ? H.fmtNum(pr.sold_mw || 0) + ' mW · ' + pr.agreements.length + ' buyers' : 'Agreements unavailable', null, pr.sold_mw ? 'live' : 'muted'],
            ['earnings', coinsText(pr.earnings), null, (pr.earnings || []).length ? 'ok' : 'muted'],
            ['collateral', coinsText(pr.collateral), null, 'muted'],
          ]));
          host.appendChild(doorRow([
            { label: 'Collect', primary: true, onClick: function () { providerDoor(pr.id, 'withdraw', {}, ctx); } },
            { label: 'Terms', onClick: function () { add('provider', { id: pr.id }); } },
          ]));
        });
      }).catch(function (e) { fail(host, 'Providers', e); });
    },
  });

  var PROVIDER_ACTIONS = [
    { value: 'capacity_min', label: 'Smallest contract (mW)' }, { value: 'capacity_max', label: 'Largest contract (mW)' },
    { value: 'duration_min', label: 'Shortest contract (blocks)' }, { value: 'duration_max', label: 'Longest contract (blocks)' },
    { value: 'access', label: 'Who may buy' }, { value: 'withdraw', label: 'Collect earnings' }, { value: 'delete', label: 'Delete' },
  ];
  T.register('provider', {
    label: 'Provider ticket', cadenceMs: 0,
    describe: function (p) { return 'Provider' + (p && p.id ? ' · ' + p.id : ''); },
    params: [{ key: 'id', label: 'Provider id', kind: 'id', kinds: [10], placeholder: '10-5' }],
    render: function (host, p) {
      host.innerHTML = '';
      var pv = null;
      var argsOf = function (v) { return { value: v.value, policy: v.policy }; };
      host.appendChild(ticket({
        cta: 'Sign',
        doneText: 'signed',
        fields: function (v) {
          var a = v.action || 'capacity_max';
          var f = [
            { key: 'provider', label: 'Provider', kind: 'text', value: (p && p.id) || '', placeholder: '10-5' },
            { key: 'action', label: 'Change', kind: 'choice', options: PROVIDER_ACTIONS, value: a },
          ];
          if (a === 'access') f.push({ key: 'policy', label: 'Sells to', kind: 'choice', options: [{ value: 'open', label: 'anyone' }, { value: 'guild', label: 'granted players' }, { value: 'closed', label: 'nobody new' }] });
          else if (a !== 'withdraw' && a !== 'delete') f.push({ key: 'value', label: 'New value', placeholder: '1000' });
          return f;
        },
        preview: function (v) {
          pv = null;
          var a = v.action || 'capacity_max';
          if (!v.provider || (/^(capacity|duration)_/.test(a) && !v.value)) return null;
          return invoke('terminal_provider_preview', { providerId: v.provider, action: a, args: argsOf(v) })
            .then(function (r) { return r && r.ok === false ? { ok: false, refusal: (r.problems || []).join('; '), warnings: r.warnings } : r; });
        },
        facts: function (r) {
          pv = r;
          return [['change', r.summary, null, 'live'], ['earnings now', coinsText(r.earnings), null, 'muted'], ['open contracts', r.open_agreements == null ? 'Unavailable' : String(r.open_agreements), null, 'muted']];
        },
        confirm: function (v) {
          return pv ? { title: pv.summary + '?', cta: (v.action === 'delete' ? 'Delete' : 'Sign'), rows: [['Provider', pv.provider_id], ['Message', pv.message]] } : null;
        },
        submit: function (v) {
          if (!pv) return Promise.reject(new Error('fill in the change and wait for the check'));
          return invoke('terminal_provider_action', { providerId: v.provider, action: v.action || 'capacity_max', args: argsOf(v) });
        },
      }));
    },
  });

  /* ── SUBSTATIONS: the stations you run, and their per-player cap ────────
   *
   * Chain v0.23: a substation's share is (usable − load) ÷ connections, then
   * held at its connectionCapacityMaximum when that is above 0. The cap keeps
   * every connection's share steady while the station has more than it needs
   * — a new connection stops diluting everyone — and it is a ceiling, never a
   * guarantee. Rust (mcp/substations.rs) checks the standing exactly as the
   * keeper does and names who a lower cap would cut off. */
  var subRow = function (s) {
    return {
      id: s.id, guild: s.guild_owned ? s.owner : null, load: Number(s.load_mw) || 0, capacity: Number(s.capacity_mw) || 0, fmt: H.fmtWatts,
      connections: Number(s.connection_count) || 0, perConnection: H.fmtWatts(Number(s.share_mw) || 0),
      cap: Number(s.connection_max_mw) > 0 ? H.fmtWatts(Number(s.connection_max_mw)) : null, capped: !!s.capped,
      attn: s.closing ? 'closing' : (s.can_update ? null : 'read only'),
      owner: s.owner ? { id: s.owner } : null,
    };
  };
  T.register('substations', {
    label: 'Substations', cadenceMs: 30000,
    describe: function () { return 'Substations'; },
    render: function (host, p, ctx) {
      return invoke('terminal_substations').then(function (d) {
        host.innerHTML = '';
        var list = (d && d.substations) || [];
        if (!list.length) { host.appendChild(H.stateBlock('info', 'You run no substations.')); return; }
        var table = H.resultTable();
        list.forEach(function (s) {
          table.appendChild(window.StructsCards.substation.row(subRow(s), { onClick: function () { add('substation', { id: s.id }); } }));
        });
        host.appendChild(table);
      }).catch(function (e) { fail(host, 'Substations', e); });
    },
  });

  /* kW as typed → whole mW, or null while the field cannot be read. */
  var kwToMw = function (v) {
    var t = String(v == null ? '' : v).trim();
    if (!t) return null;
    var n = Number(t);
    return isFinite(n) && n >= 0 ? Math.round(n * 1e6) : null;
  };
  T.register('substation', {
    label: 'Substation ticket', cadenceMs: 0,
    describe: function (p) { return 'Substation' + (p && p.id ? ' · ' + p.id : ''); },
    params: [{ key: 'id', label: 'Substation id', kind: 'id', kinds: [4], placeholder: '4-12' }],
    render: function (host, p) {
      host.innerHTML = '';
      var pv = null;
      host.appendChild(ticket({
        cta: 'Sign',
        doneText: 'signed',
        fields: [
          { key: 'substation', label: 'Substation', kind: 'text', value: (p && p.id) || '', placeholder: '4-12', inputmode: 'text' },
          { key: 'kw', label: 'Per-player cap (kW)', placeholder: '0 = unlimited', inputmode: 'decimal' },
        ],
        preview: function (v) {
          pv = null;
          var mw = kwToMw(v.kw);
          if (!v.substation || mw == null) return null;
          return invoke('terminal_substation_preview', { substationId: v.substation, action: 'connection_max', args: { value: mw } })
            .then(function (r) { return r && r.ok === false ? { ok: false, refusal: (r.problems || []).join('; '), warnings: r.warnings } : r; });
        },
        facts: function (r) {
          pv = r;
          var now = Number(r.share_mw) || 0, after = Number(r.share_after_mw) || 0, cut = (r.knocked_offline || []).length;
          var f = [
            ['change', r.summary, null, 'live'],
            ['cap now', Number(r.connection_max_mw) > 0 ? H.fmtWatts(Number(r.connection_max_mw)) : 'unlimited', null, 'muted'],
            ['share each', H.fmtWatts(now) + ' → ' + H.fmtWatts(after), null, after < now ? 'bad' : null],
            ['connections', H.fmtInt(Number(r.connection_count) || 0), null, 'muted'],
          ];
          if (cut) f.push(['lose power', H.fmtInt(cut), null, 'bad']);
          return f;
        },
        confirm: function () {
          if (!pv) return null;
          var cut = pv.knocked_offline || [];
          var rows = [
            ['Substation', pv.substation_id],
            ['Share each', H.fmtWatts(Number(pv.share_mw) || 0) + ' → ' + H.fmtWatts(Number(pv.share_after_mw) || 0)],
          ];
          if (cut.length) rows.push(['Lose power', cut.slice(0, 6).join(', ') + (cut.length > 6 ? ' +' + (cut.length - 6) : '')]);
          rows.push(['Message', pv.message]);
          return { title: pv.summary + '?', cta: 'Sign', rows: rows };
        },
        submit: function (v) {
          var mw = kwToMw(v.kw);
          if (!pv || mw == null) return Promise.reject(new Error('fill in the cap and wait for the check'));
          return invoke('terminal_substation_action', { substationId: v.substation, action: 'connection_max', args: { value: mw } });
        },
      }));
    },
  });

})();
