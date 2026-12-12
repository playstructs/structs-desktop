// Decks: a deck of live cards, the command line, arrange, share, seats, the library.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';

const opts = { rooms: ['decks'], fixtures: ['decks'] };
const click = (w, label, root) => { const a = [...(root || w.document.getElementById('workspace')).querySelectorAll('a, [role=button]')].find(n => n.textContent.trim() === label || n.getAttribute('aria-label') === label); if (!a) throw Error('no control ' + label); a.click(); };
const has = (w, label) => [...w.document.querySelectorAll('a')].some(n => n.textContent.trim() === label);
const card = (w, id) => w.document.querySelector('[data-card="' + id + '"]');
const type = (w, input, v) => { input.value = v; input.dispatchEvent(new w.Event('input', { bubbles: true })); };
const float = w => w.document.querySelector('.sx-float');
const sign = async (w, verb) => { [...float(w).querySelectorAll('a')].find(a => a.textContent === verb).click(); await settle(w, 80); };

// ── A deck ────────────────────────────────────────────────────────────────
let w = await boot({ ...opts, hash: '#decks' });
await settle(w, 120);
const tabs = () => [...w.document.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent);
check('the saved decks are the sub-tabs, then the library', tabs().join('|') === 'NIGHT WATCH|ECONOMY|TERN WATCH|LIBRARY', tabs().join('|'));
check('with no deck named, the active deck opens', w.location.hash === '#decks/night-watch' && w.document.querySelector('.sui-screen-nav-item.sui-mod-active').textContent === 'NIGHT WATCH');
check('every saved card is drawn', w.document.querySelectorAll('[data-card]').length === 6);
check('live raid card reads the raid on us', /2-223/.test(card(w, 'raid-1').textContent) && /ON US/.test(card(w, 'raid-1').textContent) && /KESTREL/.test(card(w, 'raid-1').textContent) && /238/.test(card(w, 'raid-1').textContent));
check('the raid card leads to the raid', card(w, 'raid-1').querySelector('a[href="#spectator/planet/2-223"]')?.textContent === 'WATCH');
check('power card reads milliwatts as kW and warns when tight', /9\.2KW/.test(card(w, 'power-1').textContent) && /10\.0KW/.test(card(w, 'power-1').textContent) && /HEADROOM800W/.test(card(w, 'power-1').textContent) && card(w, 'power-1').classList.contains('sx-warn'), card(w, 'power-1').textContent);
check('orders card puts blocked and held first, with the running count', /RAIDBLOCKED/.test(card(w, 'orders-1').textContent) && /INFUSEHOLDING/.test(card(w, 'orders-1').textContent) && /12 RUNNING/.test(card(w, 'orders-1').textContent));
check('proofs card reads the queue and the hash rate', /2RUNNING/.test(card(w, 'proofs-1').textContent) && /WAITING5/.test(card(w, 'proofs-1').textContent) && /412 MH\/S/.test(card(w, 'proofs-1').textContent) && /MINE62%/.test(card(w, 'proofs-1').textContent));
check('needs-you card lists what waits', /RAID HAS NO COMMAND SHIP/.test(card(w, 'needs-1').textContent) && /^NEEDS YOU/.test(card(w, 'needs-1').textContent));
check('a saved card with no reading here is a way into its room, never a dead card', !/NO READING/.test(card(w, 'banks-1').textContent) && card(w, 'banks-1').querySelector('a[href="#guild/token"]')?.textContent === 'OPEN GUILD BANKS' && /LINK$/.test(card(w, 'banks-1').firstChild.textContent));
check('a card shows its age', /NOW$/.test(card(w, 'power-1').firstChild.textContent));
check('the footer counts the cards', /6 CARDS · SAVED/.test(text(w)));
check('each source is read once for the deck', calls(w, 'terminal_energy').length === 1 && calls(w, 'mcp_raids').length === 1);

// pop out
click(w, 'POP OUT'); await settle(w);
check('pop out opens the deck in its own window on the route the app accepts', calls(w, 'open_console_workspace').at(-1).args.route === 'decks/saved/night-watch');

// the command line
const cmd = w.document.querySelector('input[aria-label="Command"]');
type(w, cmd, 'alp'); await settle(w, 80);
check('the command line finds a card and previews it live', /CARDALPHAONE PLAYER/.test(text(w)) && /PREVIEW/.test(card(w, 'preview').textContent) && /2,419ALPHA/.test(card(w, 'preview').textContent), card(w, 'preview')?.textContent);
check('the wallet card reads precise units, tokens, ore and what is not in the vault', /HYDRO4,200/.test(card(w, 'preview').textContent) && /ORE640/.test(card(w, 'preview').textContent) && /NOT IN VAULT12/.test(card(w, 'preview').textContent));
check('nothing is saved by looking', calls(w, 'terminal_layout_set').length === 0);
click(w, 'PIN TO DECK'); await settle(w, 200);
let saved = calls(w, 'terminal_layout_set').at(-1);
check('pin saves the deck with the new card and the next version', saved && saved.args.workspace === 'night-watch' && saved.args.layout.cards.length === 7 && saved.args.layout.cards[6].type === 'wallet' && saved.args.layout.version === 5);
check('after the save the deck is read again', /7 CARDS · SAVED/.test(text(w)));

// arrange
click(w, 'ARRANGE'); await settle(w);
click(w, 'Move POWER earlier'); await settle(w);
click(w, 'Take GUILD BANKS off the deck'); await settle(w);
check('arranging is a draft until saved', /6 CARDS · NOT SAVED/.test(text(w)) && calls(w, 'terminal_layout_set').length === 1);
click(w, 'SAVE'); await settle(w, 200);
saved = calls(w, 'terminal_layout_set').at(-1);
check('save writes the new order', saved.args.layout.cards.map(c => c.id).slice(0, 2).join() === 'power-1,raid-1' && !saved.args.layout.cards.some(c => c.type === 'banks'));

// a refused save
w.__FIX__.terminal_layout_set = () => { throw new Error('Deck store is read only'); };
click(w, 'ARRANGE'); await settle(w); click(w, 'Move ORDERS earlier'); await settle(w); click(w, 'SAVE'); await settle(w, 120);
check('a refused save is shown in the backend words and the draft is kept', /DECK STORE IS READ ONLY/.test(text(w)) && /NOT SAVED/.test(text(w)));

// ── Card states ───────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#decks/night-watch', fix: {
  terminal_energy: () => { throw new Error('Guild service down'); },
  mcp_orders_status: { orders: [], counts: { running: 0, holding: 0, blocked: 0 } },
  mcp_raids: { raids: [] }, mcp_needs_you: { count: 0, rows: [] },
} });
await settle(w, 120);
check('source down: the card says why in the backend words and offers a re-read', /GUILD SERVICE DOWN/.test(card(w, 'power-1').textContent) && /NEVER READ/.test(card(w, 'power-1').textContent) && /READ AGAIN/.test(card(w, 'power-1').textContent) && /OFF$/.test(card(w, 'power-1').firstChild.textContent));
check('empty: the card says so in a few words', /NO ORDERS YET/.test(card(w, 'orders-1').textContent) && /NO LIVE RAID/.test(card(w, 'raid-1').textContent) && /NOTHING NEEDS YOU/.test(card(w, 'needs-1').textContent));
w.__FIX__.terminal_energy = { supply_mw: 10000000, draw_mw: 4000000, headroom_mw: 6000000 };
click(w, 'READ AGAIN', card(w, 'power-1')); await settle(w, 80);
check('read again recovers the card', /4\.0KW/.test(card(w, 'power-1').textContent) && !/GUILD SERVICE DOWN/.test(card(w, 'power-1').textContent));

// ── The card types the owner's saved decks hold (real shapes: people, feed, stats by section, a player, a retired type) ──
{
  let owner = { version: 9, title: 'Night watch', cards: [
    { id: 'people-1', type: 'people', params: {}, w: 1 }, { id: 'feed-1', type: 'feed', params: { span: '24' }, w: 2 }, { id: 'stats-1', type: 'stats', params: { section: 'universe' }, w: 2 },
    { id: 'stats-2', type: 'stats', params: { section: 'trends' }, w: 1 }, { id: 'stats-3', type: 'stats', params: { section: 'players' }, w: 1 }, { id: 'stats-4', type: 'stats', params: { section: 'raids' }, w: 1 },
    { id: 'stats-5', type: 'stats', params: { section: 'guilds' }, w: 1 }, { id: 'player-1', type: 'player', params: { id: '1-61' }, w: 1 }, { id: 'record-1', type: 'record', params: { id: '1-195' }, w: 1 },
    { id: 'fuel-1', type: 'fuel', params: {}, w: 1 }, { id: 'help-1', type: 'help', params: {}, w: 1 },
  ] };
  const layout = { terminal_layout_get: a => JSON.parse(JSON.stringify(owner)), terminal_layout_set: a => { owner = JSON.parse(JSON.stringify(a.layout)); return JSON.parse(JSON.stringify(owner)); } };
  w = await boot({ ...opts, hash: '#decks/night-watch', fix: layout });
  await settle(w, 150);
  const t = id => card(w, id).textContent, badge = id => card(w, id).firstChild.textContent;
  check('no saved card is dead: none says NO READING or OFF', ![...w.document.querySelectorAll('[data-card]')].some(n => /NO READING/.test(n.textContent) || /OFF$/.test(n.firstChild.textContent)), [...w.document.querySelectorAll('[data-card]')].map(n => n.firstChild.textContent).join('|'));
  check('people card reads who is playing now from game stats', /^PEOPLE/.test(t('people-1')) && /2HERE THIS HOUR/.test(t('people-1')) && /MARROW4M/.test(t('people-1')) && /1-6134M/.test(t('people-1')) && /TODAY33/.test(t('people-1')) && /NOW$/.test(badge('people-1')), t('people-1'));
  check('feed card reads the activity feed, newest first, with its time', /^FEED/.test(t('feed-1')) && /SWEPT 50α FROM 25 PLAYER\(S\) TO YOU/.test(t('feed-1')) && /TURNED THE WEB DASHBOARD ON/.test(t('feed-1')) && /\d\d:\d\d/.test(t('feed-1')) && card(w, 'feed-1').querySelector('a[href="#lab/history"]'), t('feed-1'));
  check('the feed card asks for a short feed', calls(w, 'mcp_feed_lines').length === 1 && calls(w, 'mcp_feed_lines')[0].args.limit === 12);
  check('stats card draws its saved section: galaxy', /^GALAXY/.test(t('stats-1')) && /PLAYERS15,295/.test(t('stats-1')) && /GUILDS20/.test(t('stats-1')) && /PLANETS111K/.test(t('stats-1')) && /STRUCTS344K/.test(t('stats-1')), t('stats-1'));
  check('stats card: trends draws the block series', /^TRENDS/.test(t('stats-2')) && /12ACTS \/ BLOCK/.test(t('stats-2')) && !!card(w, 'stats-2').querySelector('svg, canvas, .sx-stepline, [role=img]'), t('stats-2'));
  check('stats card: players, raids, guilds', /2HERE THIS HOUR/.test(t('stats-3')) && /NEW · 7 DAYS9/.test(t('stats-3')) && /0LIVE RAIDS/.test(t('stats-4')) && /LOST TODAY1,521/.test(t('stats-4')) && /SN CORP9,919/.test(t('stats-5')), t('stats-3') + t('stats-4') + t('stats-5'));
  check('people and stats share one read of the snapshot', calls(w, 'mcp_game_stats_snapshot').length === 1);
  check('a saved player card opens that player; a record card opens that record', /1-61/.test(t('player-1')) && /LINK$/.test(badge('player-1')) && card(w, 'record-1').querySelector('a[href="#lab/record/1-195"]')?.textContent === 'OPEN RECORD' && card(w, 'fuel-1').querySelector('a[href="#energy"]')?.textContent === 'OPEN POWER');
  check('a retired card type says so and can be removed', /RETIRED$/.test(badge('help-1')) && /HELP/.test(t('help-1')) && [...card(w, 'help-1').querySelectorAll('a')].some(a => a.textContent === 'REMOVE'));
  click(w, 'REMOVE', card(w, 'help-1')); await settle(w);
  check('removing goes through a ticket naming the card and the deck', /REMOVE CARD/.test(float(w).textContent) && /HELP/.test(float(w).textContent) && /NIGHT WATCH/.test(float(w).textContent) && calls(w, 'terminal_layout_set').length === 0);
  await sign(w, 'REMOVE');
  const saved = calls(w, 'terminal_layout_set').at(-1);
  check('the removal saves the deck without that card and nothing else changed', saved && saved.args.workspace === 'night-watch' && saved.args.layout.cards.length === 10 && !saved.args.layout.cards.some(c => c.id === 'help-1') && saved.args.layout.cards[0].id === 'people-1');
  click(w, 'DONE', float(w)); await settle(w, 150);
  check('after the removal the deck is read again', !card(w, 'help-1') && !!card(w, 'people-1') && /10 CARDS · SAVED/.test(text(w)));
  w = await boot({ ...opts, hash: '#decks/night-watch', fix: { ...layout, mcp_game_stats_snapshot: { totals: {}, series: [], guilds: [] }, mcp_feed_lines: () => { throw new Error('Feed store locked'); } } });
  await settle(w, 150);
  check('stats not read yet and a failed feed say so', /NOT READ YET/.test(card(w, 'stats-1').textContent) && /NOT READ YET/.test(card(w, 'people-1').textContent) && /FEED STORE LOCKED/.test(card(w, 'feed-1').textContent) && /READ AGAIN/.test(card(w, 'feed-1').textContent));
}

// ── Tabs inside a deck, chart, targets, cluster ───────────────────────────
w = await boot({ ...opts, hash: '#decks/economy' });
await settle(w, 120);
check('a deck with tabs shows the first tab', w.document.querySelectorAll('[data-card]').length === 3 && !card(w, 'cluster-1'));
check('chart card reads its saved series', /ORE 7D/.test(card(w, 'chart-1').textContent) && /4,212ORE/.test(card(w, 'chart-1').textContent) && /7D/.test(card(w, 'chart-1').textContent) && card(w, 'chart-1').querySelector('.sx-bars'));
check('the chart asks for exactly the saved series and window', calls(w, 'terminal_chart_series')[0].args.series[0].metric === 'ore_mined' && calls(w, 'terminal_chart_series')[0].args.windowS === 604800);
check('targets card counts only targets in reach and names the best', /IN REACH2/.test(card(w, 'targets-1').textContent) && /BEST2-8840/.test(card(w, 'targets-1').textContent) && /4\.2 MIN/.test(card(w, 'targets-1').textContent));
click(w, 'WORK'); await settle(w, 80);
check('the other tab shows its cards', /CONTRIBUTING/.test(card(w, 'cluster-1').textContent) && /NODEIN SYNC/.test(card(w, 'cluster-1').textContent) && /SIGNED41 OF 60/.test(card(w, 'cluster-1').textContent));

// ── A seat deck ───────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#decks/seat-tern' });
await settle(w, 150);
check('a seat deck reads its owner', /SEAT/.test(text(w)) && /TERN 1-61/.test(text(w)) && /CAN HOLD ORDERS/.test(text(w)) && /HELD · PATROL/.test(text(w)));
check('seat cards draw the owner readings', /8\.4KW/.test(card(w, 'power-s').textContent) && /RUNNING9/.test(card(w, 'orders-s').textContent) && /BLOCKED2/.test(card(w, 'orders-s').textContent));
check('a card the owner does not share says so', /NOT SHARED/.test(card(w, 'wallet-s').textContent) && calls(w, 'mcp_inventory').length === 0);
check('a seat deck cannot be rearranged or shared', !has(w, 'ARRANGE') && !has(w, 'SHARE DECK'));
click(w, 'HOLD ALL'); await settle(w);
check('holding the owner Orders goes through a ticket', /HOLD ALL ORDERS/.test(float(w).textContent) && calls(w, 'mcp_seat_hold').length === 0);
await sign(w, 'HOLD');
check('the hold names the code, the owner and the scope', JSON.stringify(calls(w, 'mcp_seat_hold')[0].args) === JSON.stringify({ code: '2345-6789-ABCD', owner: '1-61', scope: 'all' }));
click(w, 'DONE', float(w)); await settle(w, 120);
check('after the hold the owner is asked again', /HELD · PATROL RAID/.test(text(w)));

// ── Share ─────────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#decks/night-watch/share' });
await settle(w, 150);
check('share lists the live codes for this deck only', /CODES · 2/.test(text(w)) && /ABCD-EFGH-2345/.test(text(w)) && /JKMN-PQRS-6789/.test(text(w)) && !/TVWX/.test(text(w)));
check('a seat shows what it sees and can hold', /TERNLIVEORDERS/.test(text(w)) && /#GUILD 0-1OWN DATANO/.test(text(w)));
click(w, 'REVOKE'); await settle(w);
check('revoke is a ticket', /REVOKE CODE/.test(float(w).textContent) && calls(w, 'mcp_deck_revoke').length === 0);
await sign(w, 'REVOKE');
check('revoke names the code', calls(w, 'mcp_deck_revoke')[0].args.code === 'ABCD-EFGH-2345');
click(w, 'DONE', float(w)); await settle(w, 120);
check('after revoking the codes are read again', /CODES · 1/.test(text(w)));
click(w, 'NEW CODE'); await settle(w);
check('a new code is a ticket that says who and what', /SHARE DECK/.test(float(w).textContent) && /#GUILD 0-1/.test(float(w).textContent) && /THEIR OWN DATA/.test(float(w).textContent));
await sign(w, 'PUBLISH');
const sh = calls(w, 'mcp_deck_share')[0].args;
check('publishing sends the deck, the room and the saved layout', sh.deck === 'night-watch' && sh.to === '!guild:hydro' && sh.seat === 'opener' && sh.can_hold === false && sh.expected_layout.cards.length === 6);
check('the new code is shown on the ticket', /DECK NEWC-ODE2-3456/.test(float(w).textContent));
click(w, 'DONE', float(w)); await settle(w, 120);
// a bad player id never reaches the backend
[...w.document.querySelectorAll('input[type=radio]')].find(i => i.nextSibling.nextSibling.textContent === 'ONE PLAYER').click(); await settle(w);
click(w, 'NEW CODE'); await settle(w);
check('a direct share needs a player id', /ENTER A PLAYER ID/.test(text(w)) && !float(w));
// open a code
const code = w.document.querySelector('input[aria-label="Paste a code"]');
code.value = 'deck 7777-8888-9999'; click(w, 'OPEN'); await settle(w, 80);
check('a pasted code is previewed before anything is saved', /DECKWAR ROOM/.test(text(w)) && /FROMILEX/.test(text(w)) && calls(w, 'terminal_layout_set').length === 0 && calls(w, 'mcp_deck_import')[0].args.code === '7777-8888-9999');
click(w, 'ADD TO MY DECKS'); await settle(w, 250);
check('adding saves it as a new deck and opens it', calls(w, 'terminal_layout_set').length === 1 && /^#decks\/deck-/.test(w.location.hash) && /WAR ROOM/.test(tabs().join('|')), w.location.hash + ' ' + tabs().join('|'));
await go(w, '#decks/night-watch/share'); await settle(w, 120);
w.document.querySelector('input[aria-label="Paste a code"]').value = 'AAAA-BBBB-CCCC'; click(w, 'OPEN'); await settle(w, 80);
check('a refused code is shown in the backend words', /THIS CODE WAS REVOKED/.test(text(w)));

// ── Library ───────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#decks/library' });
await settle(w, 150);
check('the library lists the card kinds by category', /ALL15/.test(text(w)) && /MILITARY2/.test(text(w)) && /15 OF 15/.test(text(w)) && /LIVE RAID/.test(text(w)));
check('the library lists every saved deck', /MY DECKS · 3/.test(text(w)) && /TERN WATCH/.test(text(w)));
type(w, w.document.querySelector('input[aria-label="Find a card"]'), 'chart'); await settle(w);
check('find narrows the cards', /1 OF 15/.test(text(w)) && /EDITOR/.test(text(w)));
click(w, 'Pin CHART to Night watch'); await settle(w, 250);
check('pin adds the card to the deck and opens it', calls(w, 'terminal_layout_set').at(-1).args.layout.cards.at(-1).type === 'chart' && w.location.hash === '#decks/night-watch');
check('a chart with no series says so', /NO SERIES SET/.test([...w.document.querySelectorAll('[data-card]')].at(-1).textContent));
await go(w, '#decks/library'); await settle(w, 120);
type(w, w.document.querySelector('input[aria-label="Deck name"]'), 'War room'); click(w, 'NEW DECK'); await settle(w, 250);
const made = calls(w, 'terminal_layout_set').at(-1).args;
check('a new deck is saved empty under its name and opened', made.layout.title === 'War room' && made.layout.cards.length === 0 && made.layout.version === 1 && w.location.hash === '#decks/' + made.workspace && /NO CARDS YET/.test(text(w)));
await go(w, '#decks/library'); await settle(w, 120);
click(w, 'DELETE'); await settle(w);
check('deleting a deck is a ticket', /DELETE DECK/.test(float(w).textContent) && calls(w, 'terminal_workspace_delete').length === 0);
await sign(w, 'DELETE');
check('delete names the deck', calls(w, 'terminal_workspace_delete')[0].args.name === 'night-watch');

// ── Old routes, failure, none ─────────────────────────────────────────────
w = await boot({ ...opts, hash: '#decks/saved/economy/section/wallet-1' });
await settle(w, 150);
check('the old saved-deck route opens the deck', w.location.hash === '#decks/economy' && !!card(w, 'wallet-1'));
w = await boot({ ...opts, hash: '#decks/gone' });
await settle(w, 100);
check('a deck that is not saved here says so', /THIS DECK IS NOT SAVED HERE/.test(text(w)));
w = await boot({ ...opts, hash: '#decks', fix: { terminal_workspaces: () => { throw new Error('Deck store unavailable'); } } });
await settle(w, 100);
check('a failed read shows the backend words with a retry', /DECK STORE UNAVAILABLE/.test(text(w)) && /TRY AGAIN/.test(text(w)));
w = await boot({ ...opts, hash: '#decks', fix: { terminal_workspaces: { active: null, names: [], titles: {} } } });
await settle(w, 150);
check('with no decks the library opens', w.location.hash === '#decks/library' && /NO DECKS YET/.test(text(w)));
done();
