// Observed Matrix room rules for People controls. The homeserver authorizes the write.
(function () {
  'use strict';
  window.ChatRoomAuthority = function (snapshot, actor, room) {
    if (!actor || snapshot?.actor !== actor || snapshot.room_id !== room ||
        !snapshot.create?.content || !Object.hasOwn(snapshot, 'levels')) throw Error('Room permissions unavailable for this account.');
    const content = snapshot.create.content, levels = snapshot.levels;
    const version = Number(content.room_version ?? '1');
    const creator = version >= 11 ? snapshot.create.sender : content.creator || snapshot.create.sender;
    if (!Number.isInteger(version) || version < 1 || !creator || (levels !== null && (typeof levels !== 'object' || Array.isArray(levels)))) {
      throw Error('Room permission rules unavailable.');
    }
    const creators = new Set([creator, ...(version >= 12 && Array.isArray(content.additional_creators) ? content.additional_creators : [])]);
    function level(value, fallback) {
      if (value === undefined) return fallback;
      if (version < 10 && typeof value === 'string' && /^-?\d+$/.test(value)) value = Number(value);
      return Number.isSafeInteger(value) ? value : NaN;
    }
    function power(id) {
      if (version >= 12 && creators.has(id)) return Infinity;
      if (levels === null && id === creator) return 100;
      return level(levels?.users?.[id], level(levels?.users_default, 0));
    }
    const own = power(actor), kick = level(levels?.kick, 50), ban = level(levels?.ban, 50);
    // Older snapshots expose the joined room but omit the sender's membership.
    const joined = !Object.hasOwn(snapshot, 'actor_membership') || snapshot.actor_membership === 'join';
    const invite = joined && own >= level(levels?.invite, 0);
    const required = level(levels?.events?.['m.room.power_levels'], level(levels?.state_default, 50));
    const maximum = levels && Number.isFinite(own) ? own : Number.MAX_SAFE_INTEGER;
    function roleRestriction(id) {
      if (!joined) return 'Room roles can only be changed by a joined member.';
      if (id && power(id) === Infinity) return 'Creator authority cannot be changed in this room version.';
      if (Number.isNaN(own) || Number.isNaN(required) || (id && Number.isNaN(power(id)))) return 'Room role levels unavailable.';
      if (own < required) return 'Editing room roles requires power level '+required+'. Your level is '+own+'.';
      if (id && id !== actor && Object.hasOwn(levels?.users || {},id) && own <= power(id))
        return 'Changing this member’s assigned level requires a level above '+power(id)+'.';
      return '';
    }
    function actions(id, membership) {
      if (!joined) return [];
      const lower = id !== actor && (!id || own > power(id));
      const options = [];
      if (!membership && invite && id !== actor) options.push('invite');
      if (lower && membership !== 'ban' && own >= kick) options.push('kick');
      if (lower && membership !== 'ban' && own >= ban) options.push('ban');
      if (lower && membership !== 'join' && own >= kick && own >= ban) options.push('unban');
      return options;
    }
    return {power, creator, actions, invite, roleRestriction, maximum};
  };
})();
