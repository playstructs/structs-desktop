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

      const actions = node('div', null, 'actions');
      if (context.showCohort && operator) actions.append(button('View cohort in Armada', () => context.showCohort(profileId)));
      const edit = button(profile.builtin ? 'Copy Behaviour' : 'Edit Behaviour', () => window.ConsoleBehaviourEditor(context));
      edit.disabled = !operator || !profile.document;
      actions.append(edit);
      body.append(actions, node('h3', 'Build preview'));

      const preview = profile.preview;
      if (preview) {
        body.append(node('p', 'From an empty player · ' + (preview.verdict || 'Readiness unavailable')));
        if (preview.blind?.length) body.append(node('p', 'Uncovered Command Ship ambits · ' + preview.blind.join(', '), 'roster-exception'));
        if (preview.unknown_types?.length) body.append(node('p', 'Unrecognised Struct types · ' + preview.unknown_types.join(', ')));
        // Older releases returned names without locations or a full-sequence coverage index.
        const steps = Array.isArray(preview.steps) ? preview.steps : preview.builds?.map(type_name => ({type_name}));
        if (steps?.length) {
          const list = node('ol', null, 'behaviour-build-sequence');
          list.setAttribute('aria-label', 'Build order');
          steps.forEach((step, index) => {
            const row = node('li'), content = node('div', null, 'behaviour-build-step');
            const slug = String(step.type_name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
            const art = window.ConsoleStructPortrait?.(node, {type_slug:slug});
            if (art) content.append(art);
            const label = node('span');
            label.append(node('strong', step.type_name));
            if (step.target && step.ambit) label.append(node('small', step.target + ' · ' + step.ambit));
            if (Array.isArray(preview.steps) && index + 1 === preview.covered_after) {
              row.classList.add('coverage-step');
              label.append(node('small', 'All Command Ship ambits covered', 'coverage-label'));
            }
            content.append(label);
            row.append(content);
            list.append(row);
          });
          body.append(list);
        } else body.append(node('p', steps ? 'No builds in this preview.' : 'Build order unavailable.'));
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

    } catch (error) {
      if (current()) body.replaceChildren(node('p', String(error.message || error)));
    }
  });
};
