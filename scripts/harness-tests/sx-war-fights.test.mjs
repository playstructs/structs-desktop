// War ▸ Fights and Command ▸ Since You Left: the raid on you, the ways out of it, your own raids, and the ones that ended.
// Run from the repo root.
import { check, done, settle, go, calls, text } from './_sx.mjs';
import { at, $, $$, say, btn, off, press, blank } from './_war.mjs';
const last = (w, c) => calls(w, c).at(-1);

/* ── A raid on us ── */
{
  const w = await at('#war/fights', 24, 'onus'), head = () => say($(w, '.wr-head'));
  check('the raid on you comes first, whoever else is fighting: both names, the ore, one clock', /[A-Z]+-[A-Z]+.*\d:\d\d.*KESTREL/.test(head()) && $$(w, '#workspace .cm-big').length === 1 && /^#war\/fights\/2-\d+$/.test(w.location.hash), head());
  check('what decides it: their proof, your Command Ship, theirs', /Their proof ?Lands in \d:\d\d ?Your Command Ship ?Off ?Their Command Ship ?6 of 6/.test(say($(w, '.wr-race'))), say($(w, '.wr-race')));
  check('the way out is the main button and says what it does; no key or load signed anything', !!btn(w, 'POWER OFF 3') && btn(w, 'POWER OFF 3').classList.contains('sui-mod-primary') && /^POWER OFF 3 ?[A-Z][a-z]+.* off, then your Command Ship can come back/.test(say($(w, '.wr-acts'))) && !calls(w, 'mcp_structs_power_off').length);
  check('the other fights are listed with what each is doing', /OTHER FIGHTS/.test(text(w)) && /PROOF/.test(say($(w, '.wr-others'))) && /SIEGE/.test(say($(w, '.wr-others'))), say($(w, '.wr-others')));
  check('every icon on show is one the game has', !blank(w).length, blank(w).join());
  check('shots land as the app reports them: the fight is watched, not only read', calls(w, 'mcp_raid_view_watch').length >= 1);
  await settle(w, 1100);
  check('one clock for one raid: the bar tells the next thing while this fight is in front', !/RAID ON US/.test(say($(w, '#fr-now'))), say($(w, '#fr-now')));
  const c0 = say($(w, '[data-clock]')); await settle(w, 2200);
  check('the clock runs', say($(w, '[data-clock]')) !== c0, c0);
  const other = $$(w, '.wr-others .wr-row')[0]; other.click(); await settle(w, 400);
  check('another fight opens in its place, and that one is let go', calls(w, 'mcp_raid_view_unwatch').length >= 1 && $$(w, '.wr-others .wr-row').length > 0 && !/WREN-VALE.*KESTREL/.test(head()), head());
  check('a raid of ours can be called home, and says what that gives up', !!btn(w, 'CALL HOME') && /Gives up .*ore/.test(text(w)), say($(w, '.wr-acts')));
  await press(w, 'CALL HOME', 300);
  check('…it is previewed before it is signed', !calls(w, 'mcp_ticket_sign').length && calls(w, 'mcp_ticket_preview').some(x => x.args.act === 'raid_call_off'), JSON.stringify(last(w, 'mcp_ticket_preview')));
  await go(w, '#settings'); await settle(w, 100); const n = w.__CALLS__.filter(x => x.command === 'mcp_raid_state').length; await settle(w, 1600);
  check('leaving the room lets the fight go: nothing reads it any more', w.__CALLS__.filter(x => x.command === 'mcp_raid_state').length === n);
  w.close();
}

/* ── Power off, on a chain that takes its time ── */
{
  const w = await at('#war/fights', 24, 'onus'), S = w.ConsoleServices, asked = []; let signed = 0;
  S.structsPowerOffPreview = async ids => { asked.push(ids); await settle(w, 200); return { ok: true, sign: async () => { signed++; await settle(w, 300); } }; };
  btn(w, 'POWER OFF 3').click(); { const b = btn(w, 'YES, TURN OFF 3'); check('it asks once more, saying what stops', !!b && /Stops mining/.test(say($(w, '.wr-acts'))), say($(w, '.wr-acts'))); b.click(); await settle(w, 40); check('…and a double press is not a yes', !asked.length); }
  await settle(w, 420); { const b = btn(w, 'YES, TURN OFF 3'); b.click(); b.click(); await settle(w, 60); }
  check('two quick presses are one: it says SIGNING until it is done', asked.length === 1 && asked[0].length === 3 && off(btn(w, 'SIGNING')) && !btn(w, /^(POWER OFF|YES)/), say($(w, '.wr-acts')));
  $$(w, '.wr-others .wr-row')[0].click(); await settle(w, 900);
  check('…another fight opened meanwhile does not stop it, and says nothing of it', signed === 1 && !/POWERED OFF/.test(text(w)), text(w));
  w.close();
}

/* ── Their page, opened over the fight ── */
{
  const w = await at('#war/fights', 24, 'onus'), bar = () => say($(w, '#fr-now')), before = bar();
  w.location.hash = w.location.hash + '/@1-88'; await settle(w, 900);
  check('on the fight the bar leaves the raid to the page; on a player\'s page over it the raid is back in the bar', !/RAID ON US/.test(before) && /RAID ON US/.test(bar()), before + ' then ' + bar());
  w.close();
}

/* ── No fight on ── */
{
  const w = await at('#war/fights', 24, 'quiet', {}, 1200);
  check('with no fight on, the last raid is played, and the ones before it are listed with how each ended', calls(w, 'mcp_raid_replay').length >= 1 && /LAST RAIDS/.test(text(w)) && /WON/.test(text(w)) && /BEATEN/.test(text(w)) && /HELD/.test(text(w)) && /LOST/.test(text(w)), text(w));
  check('nothing asks to be signed there', !btn(w, /^(POWER OFF|CALL HOME|SEND)/));
  w.close();
  const none = await at('#war/fights', 0, 'quiet');
  check('nobody has fought yet: said once, with the way to a target', /NO RAID YET/.test(text(none)) && (btn(none, 'FIND A TARGET').click(), await settle(none, 80), none.location.hash === '#war/targets'), text(none)); none.close();
  const f = await at('#war/fights', 24, 'failed');
  check('raids that were not read are not "no raids", and never "no fight"', /FIGHTS NOT READ/.test(text(f)) && !!btn(f, 'TRY AGAIN') && !/NO RAID YET|NO FIGHT ON|FIND A TARGET/.test(text(f)), text(f)); f.close();
}

/* ── Since You Left ── */
{
  const w = await at('#command/away', 24, 'quiet', {}, 1200), t = text(w);
  check('it opens on the biggest raid, played, with what was won', /912g ORE WON/.test(t) && calls(w, 'mcp_raid_replay').length >= 1, t);
  check('what was gained while away, over the time away', /AWAY 8 H/.test(t) && /Alpha made/.test(t) && /Ore mined/.test(t) && /2of 3Raids won/.test(t), t);
  check('what to answer comes with its one button: who hit you, HIT BACK', /LOST TO SABLE/.test(t) && !!btn(w, 'HIT BACK'), t);
  btn(w, 'HIT BACK').click(); await settle(w, 200);
  check('…which opens Targets on their planet, nothing sent', /^#war\/targets\/2-\d+/.test(w.location.hash) && !calls(w, 'mcp_ticket_sign').length, w.location.hash);
  w.close();
  const f = await at('#command/away', 24, 'failed');
  check('raids not read: a dash, never "0 of 0", and never nothing to answer', /RAIDS NOT READ/.test(text(f)) && /—Raids won/.test(text(f)) && !/NOTHING TO ANSWER/.test(text(f)), text(f)); f.close();
  const z = await at('#command/away', 0, 'quiet');
  check('nothing happened: said, with something to do', /NO RAIDS/.test(text(z)) && !!btn(z, 'FIND A TARGET'), text(z)); z.close();
}

/* ── A player's and a planet's page, over War ── */
{
  const w = await at('#war/targets/@1-7100', 24, 'quiet', {}, 900), t = text(w);
  check('every icon on a page is one the game has', !blank(w).length, blank(w).join());
  check('a rival\'s page: what a raid takes, your odds, who to send', /Ore to take/.test(t) && /Your best odds/.test(t) && /WHO TO SEND/.test(t), t);
  check('…and TARGETS opens War on their planet', ([...$$(w, '.sx-dossier-acts a')].find(a => say(a) === 'TARGETS').click(), await settle(w, 150), w.location.hash.startsWith('#war/targets/2-7001')), w.location.hash);
  w.close();
}
done();
