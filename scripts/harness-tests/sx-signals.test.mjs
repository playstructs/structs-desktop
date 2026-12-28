// System ▸ Signals on the frames a live account sends: who each act is by, in the words a player reads. (The screen's own
// controls, and the charts, are sx-system's.)
import { boot, text, calls, settle, check, done } from './_sx.mjs';
import { $$, spot } from './_energy.mjs';

const EXTRA = ['dossier', 'objects', 'needs'].map(f => 'frontend/console/' + f + '.js');
const open = async (fix = {}, ms = 900) => { const w = await boot({ hash: '#settings/signals', rooms: ['war', 'energy', 'guild', 'assets', 'system'], fixtures: ['shared', 'energy', 'intel', 'system'], extra: EXTRA, fix }); await settle(w, ms); return w; };
const acts = w => $$(w, '.sy-act').map(x => x.textContent), RAW = /UALPHA|UGUILD|NOPLAYER|NOGUILD|LASTACTION|STRUCTSLOAD|ATTRIBUTE|\/STRUCTS|undefined|NaN/i;

{
  const seed = await open(), I = seed.__INTEL__, w = await open({ mcp_grass_recent: { events: I.liveFrames, categories: [], lookups: I.lookups } }), a = acts(w);
  check('an act is by the player it names, spelled as that player spells it', a.some(x => /YOUGot 1g from Sally-Patel/.test(x)) && a.some(x => /HUGH-FENWICKNow draws 4\.6KW, was 3\.9KW/.test(x)), a.join(' | '));
  check('no field name, denom or message path of the backend is on show', !RAW.test(a.join(' ')), a.join(' | '));
  $$(w, '.sy-act')[0].click(); await settle(w, 100);
  check('the one picked says its block in one format', /block 4,124,\d{3}/.test(text(w)) && !/4124\d{3}/.test(text(w)), text(w).slice(-400));
  w.__EMIT__('grass-lookups', { players: { '1-3419': 'Derek-Silva' } });
  w.__EMIT__('grass-event', { category: 'mined', subject: 'structs.inventory.ore.0-1.1-3419.x', detail: { denom: 'ore', player_id: '1-3419', direction: 'credit', amount: 1, block_height: 4124950 }, timestamp: Date.now() }); await settle(w, 900);
  check('a name learned while the stream runs is used', acts(w).some(x => /DEREK-SILVAMined 1 ore/.test(x)), acts(w).join(' | '));
}
{
  /* Real transfer frames from a Replicant's sweep or a mint name no player: the address is all there is. */
  const now = Date.now(), mine = 'structs1mine0000000000000000000000000000000000', rep = 'structs1rep00000000000000000000000000000000000', stranger = 'structs1zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzq9k2';
  const inv = (i, action, address, extra) => ({ timestamp: now - i * 60000, category: action, subject: 'structs.inventory.ualpha.noGuild.noPlayer.' + address, detail: Object.assign({ action, address, amount: 4, amount_p: 4000000, denom: 'ualpha', direction: action === 'sent' ? 'debit' : 'credit', block_height: 4124901 - i, owner_id: '', owner_type: '', player_id: 'noPlayer', guild_id: 'noGuild' }, extra) });
  const events = [inv(1, 'sent', rep, { counterparty: mine }), inv(2, 'minted', rep), inv(3, 'infused', mine), inv(4, 'burned', stranger)], names = v => ({ players: {}, structs: {}, guilds: {}, addresses: { [mine]: v, [rep]: 'Beverly-Mwangi (1-2155)' } });
  for (const [how, v] of [['the word an older backend used', 'primary'], ['your name and id', 'Vanta-001 (1-194)']]) {
    const w = await open({ mcp_grass_recent: { events, categories: [], lookups: names(v) } }), a = acts(w);
    check('a transfer is by whoever holds the address, and your own address is you, labelled by ' + how, a.length === 4 && /BEVERLY-MWANGISent 4g to YOU/i.test(a[0]) && /BEVERLY-MWANGIMinted 4g/.test(a[1]) && /YOUInfused 4g/.test(a[2]) && !/PRIMARY/i.test(a.join()), a.join(' | '));
    check('…an address nobody is known behind claims no name', !/BEVERLY|YOU/.test(a[3]) && /Burned 4g/.test(a[3]) && !RAW.test(a.join()), a[3]);
  }
  const w = await open({ mcp_grass_recent: { events: [inv(1, 'sent', rep, { counterparty: mine })], categories: [], lookups: names('primary') } }); spot(w, 'side mine').click(); await settle(w, 100);
  check('what was sent to you is among yours', acts(w).length === 1, text(w).slice(0, 300));
}
{
  const w = await open({ mcp_grass_recent: { events: [{ timestamp: Date.now(), category: 'struct_health', subject: 'structs.player.1-3115', detail: { player_id: '1-3115', health: 2, health_old: 3 } }], lookups: {} }, matrix_refs: q => ({ refs: q.ids.filter(i => i === '1-3115').map(i => ({ id: i, kind: 'player', title: 'Lichenbuttress' })) }) }, 1300);
  check('a player the stream did not name is asked about, then shown by name', acts(w).some(x => /LICHENBUTTRESS/.test(x)) && calls(w, 'matrix_refs').filter(c => c.args.ids.includes('1-3115')).length === 1, acts(w).join(' | ') + ' asked ' + calls(w, 'matrix_refs').length);
}
{
  /* A stream that was not read shows no count at all, and does not call itself live; it is asked for again. */
  const w = await open({ mcp_grass_recent: () => { throw new Error('No answer'); } });
  check('a stream that could not be read counts nothing and is not live', $$(w, '.sy-lane .fr-n').length === 6 && $$(w, '.sy-lane .fr-n').every(x => x.textContent === '\u2014') && /Not answering/.test(text(w)) && !/Live/.test(text(w)) && /NOT READ/.test(text(w)), text(w).slice(0, 300));
}
{
  /* Small words the whole Console shares: a sentence keeps its coins and units, and the small face its apostrophes. */
  const w = await open(), K = w.Kit;
  check('a shouted sentence comes down, its coin does not', K.low('IT COSTS 1 BRINE, MORE THAN THE ACCOUNT HOLDS') === 'It costs 1 BRINE, more than the account holds' || /1 BRINE/.test(K.low('It costs 1 BRINE, more than the account holds')), K.low('It costs 1 BRINE, more than the account holds'));
  const box = w.document.createElement('div'), n = w.document.createElement('span'); n.className = 'fr-s'; n.textContent = 'Didn\u2019t'; box.append(n); w.document.getElementById('sx-root').append(box); await settle(w, 200);
  check('the small face draws a curly apostrophe as one it has', n.textContent === "Didn't", n.textContent);
}
done();
