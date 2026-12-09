/* Shared fleet setup operations; battle execution remains in SimulatorChain. */
(function(root){
 'use strict';
 const Chain=root.SimulatorChain,AMBITS=Chain.AMBITS,FLAG=Chain.AMBIT_FLAG,SIDES=['player','computer'],TYPES={};
 root.SimulatorTypes.types.forEach(t=>{if(t.category==='fleet')TYPES[t.id]=t;});
 const COMMAND_ID=Object.keys(TYPES).map(Number).find(id=>TYPES[id].type==='Command Ship');
  function rng(seed) {
    var n = 2166136261;
    String(seed).split('').forEach(function (c) { n = Math.imul(n ^ c.charCodeAt(0), 16777619); });
    return function () { n += 0x6D2B79F5; var t = Math.imul(n ^ n >>> 15, 1 | n); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function fits(t, ambit) { return (t.possibleAmbit & FLAG[ambit]) !== 0; }
  function unitId(side, typeId, ambit, slot) { return side + '-' + (typeId === COMMAND_ID ? 'cmd' : ambit + '-' + slot); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  /* ── Layouts ───────────────────────────────────────────────────────────── */

  /* Random: each fleet its own size (6–16 structs, Command Ship included) in
   * random slots of random ambits, and half to all of its other structs set to
   * defend a random struct of their own fleet. */
  var RANDOM_MIN = 6, RANDOM_MAX = 16;
  function randomFleet(side, random) {
    var pick = function (list) { return list[Math.floor(random() * list.length)]; };
    var shuffle = function (list) {
      for (var i = list.length - 1; i > 0; i--) { var j = Math.floor(random() * (i + 1)); var t = list[i]; list[i] = list[j]; list[j] = t; }
      return list;
    };
    var cmd = { id: unitId(side, COMMAND_ID), side: side, type: COMMAND_ID, ambit: pick(AMBITS.filter(function (a) { return fits(TYPES[COMMAND_ID], a); })), slot: 0, protects: null };
    var total = RANDOM_MIN + Math.floor(random() * (RANDOM_MAX - RANDOM_MIN + 1));
    var cells = [];
    AMBITS.forEach(function (ambit) { for (var i = 0; i < 4; i++) cells.push({ ambit: ambit, slot: i }); });
    var units = shuffle(cells).slice(0, total - 1).map(function (c) {
      var type = pick(Object.keys(TYPES).map(Number).filter(function (id) { return id !== COMMAND_ID && fits(TYPES[id], c.ambit); }));
      return { id: unitId(side, type, c.ambit, c.slot), side: side, type: type, ambit: c.ambit, slot: c.slot, protects: null };
    });
    var fleet = [cmd].concat(units);
    var guards = shuffle(units.filter(function (u) { return TYPES[u.type].canDefend; }));
    var share = 0.5 + random() * 0.5;
    guards.slice(0, Math.max(units.length ? 1 : 0, Math.round(units.length * share))).forEach(function (u) {
      u.protects = pick(fleet.filter(function (v) { return v !== u; })).id;
    });
    return fleet;
  }

  function layout(mode, seed) {
    var random = rng(seed), units = [];
    if (mode === 'random') {
      SIDES.forEach(function (side) { units = units.concat(randomFleet(side, random)); });
      return units;
    }
    SIDES.forEach(function (side) {
      // Easy and Difficult open with the Command Ships on land; Hard keeps
      // them in space; Random draws one.
      var cmdAmbit = mode === 'random' ? AMBITS[Math.floor(random() * 4)] : mode === 'hard' ? 'space' : 'land';
      units.push({ id: unitId(side, COMMAND_ID), side: side, type: COMMAND_ID, ambit: cmdAmbit, slot: 0, protects: null });
      AMBITS.forEach(function (ambit) {
        var types = Object.keys(TYPES).map(Number).filter(function (id) { return id !== COMMAND_ID && fits(TYPES[id], ambit); });
        var count = side === 'player' ? 2 : mode === 'easy' ? 1 : mode === 'hard' ? 3 : 2;
        for (var i = 0; i < count; i++) {
          var type = types[mode === 'random' ? Math.floor(random() * types.length) : i % types.length];
          var u = { id: unitId(side, type, ambit, i), side: side, type: type, ambit: ambit, slot: i, protects: null };
          if (mode !== 'easy' && i === 0 && ambit === cmdAmbit && TYPES[type].canDefend) u.protects = unitId(side, COMMAND_ID);
          units.push(u);
        }
      });
    });
    return units;
  }

  function validate(units) {
    if (!Array.isArray(units) || units.length > 34) throw Error('A fleet has one command ship and four slots per ambit.');
    SIDES.forEach(function (side) {
      if (units.filter(function (u) { return u && u.side === side && u.type === COMMAND_ID; }).length !== 1) throw Error('Each fleet needs exactly one command ship.');
    });
    var ids = {};
    units.forEach(function (u) {
      var t = TYPES[u.type];
      if (!t || SIDES.indexOf(u.side) < 0 || AMBITS.indexOf(u.ambit) < 0 || !fits(t, u.ambit)
        || !Number.isInteger(u.slot) || u.slot < 0 || u.slot > 3 || u.id !== unitId(u.side, u.type, u.ambit, u.slot) || ids[u.id]) {
        throw Error('Invalid fleet layout.');
      }
      ids[u.id] = u;
    });
    units.forEach(function (u) {
      if (u.protects == null) return;
      var ward = ids[u.protects];
      if (typeof u.protects !== 'string' || !ward || ward.side !== u.side || ward === u || !TYPES[u.type].canDefend) throw Error('A defender guards a struct of its own fleet.');
    });
  }

  /* The same fleet flown by the other side: ids follow the side, wards with them. */
  function reside(u, side) {
    return { id: unitId(side, u.type, u.ambit, u.slot), side: side, type: u.type, ambit: u.ambit, slot: u.slot, protects: u.protects ? u.protects.replace(/^[a-z]+-/, side + '-') : null };
  }
  function swapped(units) { return units.map(function (u) { return reside(u, u.side === 'player' ? 'computer' : 'player'); }); }
  function swappedConfig(cfg) {
    var c = clone(cfg);
    c.units = swapped(c.units);
    c.charge = { player: cfg.charge.computer, computer: cfg.charge.player };
    return c;
  }

 function weapons(t){return ['primaryWeapon','secondaryWeapon'].filter(function(ws){var w=Chain.weaponField(t,ws,'');return w&&w!=='noActiveWeaponry';});}
  function readiness(units, charge) {
    var out = [];
    try { validate(units); } catch (e) { out.push({ blocking: true, text: e.message }); }
    var you = units.filter(function (u) { return u.side === 'player'; });
    var cmd = you.filter(function (u) { return u.type === COMMAND_ID; })[0];
    var reach = {};you.forEach(function(u){weapons(TYPES[u.type]).forEach(function(ws){AMBITS.forEach(function(a){if(Chain.canTargetAmbit(TYPES[u.type],ws,u.ambit,a))reach[a]=true;});});});
    var held = {};
    units.forEach(function (u) { if (u.side === 'computer') held[u.ambit] = true; });
    var blind = AMBITS.filter(function (a) { return held[a] && !reach[a]; });
    if (blind.length) out.push({ text: 'None of your weapons reach the enemy in ' + blind.join(', ') });
    if (cmd && !you.some(function (u) { return u.protects === cmd.id; })) out.push({ text: 'Your command ship has no defender' });
    var costs = [];
    you.forEach(function (u) { weapons(TYPES[u.type]).forEach(function (ws) { costs.push(Chain.weaponField(TYPES[u.type], ws, 'Charge') || 0); }); });
    var cheapest = costs.length ? Math.min.apply(null, costs) : 0;
    if (costs.length && charge < cheapest) out.push({ text: 'Opening charge ' + charge + ' is below your cheapest weapon (' + cheapest + ')' });
    return out;
  }

 function fleetOrder(a,b){return (a.type===COMMAND_ID?-1:0)-(b.type===COMMAND_ID?-1:0)||AMBITS.indexOf(a.ambit)-AMBITS.indexOf(b.ambit)||a.slot-b.slot;}
 function chainIdMap(config){const ids={},n={player:1000,computer:2000};config.units.slice().sort(fleetOrder).forEach(u=>ids[u.id]='5-'+(++n[u.side]));return ids;}
 function chainFrom(config,you={id:'1-1',name:'You',fleetId:'9-1'},cpu={id:'1-2',name:'Computer',fleetId:'9-2'}){
  validate(config.units);const ids=chainIdMap(config);try{Object.defineProperty(config,'chainIds',{value:ids,enumerable:false,configurable:true});}catch{}
  return new Chain({types:root.SimulatorTypes.types,seed:config.seed+'|'+config.difficulty,height:100000+Math.floor(rng(config.seed+'#h')()*900000),planetId:'2-1',players:[{id:you.id,name:you.name,fleetId:you.fleetId,charge:config.charge.player},{id:cpu.id,name:cpu.name,fleetId:cpu.fleetId,charge:config.charge.computer}],structs:config.units.slice().sort(fleetOrder).map(u=>({id:ids[u.id],typeId:u.type,owner:u.side==='player'?you.id:cpu.id,ambit:u.ambit,slot:u.slot,protects:u.protects?ids[u.protects]:null}))});
 }
 root.SimulatorSetup={readiness,chainFrom,chainIdMap,fleetOrder,rng,fits,unitId,clone,layout,validate,reside,swapped,swappedConfig,types:TYPES,commandId:COMMAND_ID};
})(window);
