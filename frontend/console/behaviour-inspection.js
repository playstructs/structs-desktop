/* Read the same saved Behaviour and native build preview used by the editor. */
window.ConsoleBehaviourInspection = function (context) {
  const {services, inspect, node, button, facts, profileId, operator} = context;
  return inspect('Inspect Behaviour', async (body, current) => {
    body.append(node('p', 'Reading Behaviour…'));
    try {
      const data = await services.profiles();
      if (!current()) return;
      const profile = data?.profiles?.find(row => row.id === profileId);
      if (!profile) throw Error('Behaviour unavailable: ' + profileId);

      const title = node('h3', profile.label || profile.id);
      body.replaceChildren(title);
      facts(body, [
        ['Profile ID', profile.id],
        ['Behaviour', profile.builtin ? 'Built in' : 'Custom'],
        ['Explicit assignments', data.assigned ? (Object.hasOwn(data.assigned, profileId) ? data.assigned[profileId] : 0) : null],
        ['Temperament', profile.temperament_label],
        ['Replication weight', profile.replication_weight]
      ]);

      if (context.showCohort && operator) body.append(button('View cohort in Armada', context.showCohort));

      const preview = profile.preview;
      body.append(node('h3', 'Build preview'));
      if (preview) {
        body.append(node('p', 'Starting with an empty player · ' + (preview.verdict || 'Readiness unavailable')));
        if (preview.blind?.length) body.append(node('p', 'No defence against: ' + preview.blind.join(', '), 'roster-exception'));
        if (preview.unknown_types?.length) body.append(node('p', 'Unrecognised Struct types: ' + preview.unknown_types.join(', ')));
        if (Array.isArray(preview.builds)) {
          const list = node('ol', null, 'behaviour-preview-builds');
          for (const type of preview.builds) list.append(node('li', type));
          body.append(list.children.length ? list : node('p', 'No builds in this preview.'));
        }
      } else body.append(node('p', 'Preview unavailable.'));

      const plan = node('details');
      plan.append(node('summary', 'Full build priorities'));
      if (profile.loadout?.length) {
        const priorities = node('ol');
        for (const build of profile.loadout) {
          priorities.append(node('li', build.type_name + ' × ' + build.want + ' · ' + build.target + ' / ' + build.ambit));
        }
        plan.append(priorities);
      } else plan.append(node('p', Array.isArray(profile.loadout) ? 'No build priorities.' : 'Build priorities unavailable.'));
      body.append(plan);

      body.append(node('h3', 'Activity rules'));
      const rules = [['raids', 'Raid other players'], ['refines', 'Run refineries'],
        ['explore_when_drained_only', 'Explore only after planet and stored ore are drained'],
        ['sweeps_alpha', 'Sweep Alpha to primary'], ['auto_defends', 'Maintain defence']];
      facts(body, rules.map(([key,label]) => {
        const value = profile.capabilities?.[key];
        return [label, typeof value==='boolean' ? (value ? 'On' : 'Off') : null];
      }));
      body.append(node('h3', 'Defence priorities'));
      const defence = profile.defence;
      if (Array.isArray(defence?.protect)) {
        const priorities = node('ol');
        for (const entry of defence.protect) {
          const text = typeof entry==='string' ? entry : entry.type_name +
            ' · weight ' + (entry.weight ?? 1) + (entry.by?.length ? ' · ' + entry.by.join(', ') : '');
          priorities.append(node('li', text));
        }
        body.append(priorities.children.length ? priorities : node('p', 'No protection priorities.'));
        facts(body, [['Guards on primary target', defence.guards_on_primary], ['Guards on blocker', defence.guards_on_blocker]]);
      } else body.append(node('p', 'Defence priorities unavailable.'));

      const edit = button(profile.builtin ? 'Copy Behaviour' : 'Edit Behaviour', () => window.ConsoleBehaviourEditor(context));
      edit.disabled = !operator || !profile.document;
      body.append(edit);
    } catch (error) {
      if (current()) body.replaceChildren(node('p', String(error.message || error)));
    }
  });
};
