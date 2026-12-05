const test = require('node:test');
const assert = require('node:assert');
const { publicQuestionnaire, validateSubmission, scoreSubmission, prerequisitesDoneReason, waitingReason, planNextUp } = require('./elevateSkillCheck');

const goals = [
  { value: 'job', label: 'Get hired', startPhase: null },
  { value: 'government', label: 'Get a government job', startPhase: null },
  { value: 'undecided', label: 'Not sure yet', startPhase: 1 },
];
const topic = (slug, topicGoals, phase = 1) => ({ code: slug, slug, title: slug, phase: `ELEVATE Phase ${phase}`, criteria: [{ prompt: `Do ${slug}`, weight: 1, criteria: null }], goals: topicGoals, needs: [], computerBased: false, foundation: false });
const topics = [topic('docs', ['job']), topic('forms', ['government'], 2)];

test('each goal asks about the modules that need it; "Not sure yet" starts from Phase 1', () => {
  const tracks = publicQuestionnaire(topics, goals).tracks;
  assert.deepStrictEqual(tracks.map((track) => [track.value, track.shows]), [
    ['job', ['docs']],
    ['government', ['forms']],
    ['undecided', ['docs']],
  ]);
});

test('"Not sure yet" is asked about the phase the admin picked, or every phase', () => {
  const shows = (startPhase) => publicQuestionnaire(topics, goals.map((goal) => (goal.value === 'undecided' ? { ...goal, startPhase } : goal))).tracks.at(-1).shows;
  assert.deepStrictEqual(shows(2), ['forms']);
  assert.deepStrictEqual(shows(0), ['docs', 'forms']);
  assert.deepStrictEqual(shows(1), ['docs'], 'starts from Phase 1');
  assert.deepStrictEqual(publicQuestionnaire([topics[1]], goals).tracks.at(-1).shows, ['forms'], 'Phase 1 finished: moves on to Phase 2');
});

test('a goal with no modules to ask about is not offered, and refused', () => {
  const body = (goalTrack) => ({ profile: { goalTrack, usedComputer: true }, answers: {} });
  // "Government" has no module yet; "Not sure yet" starts from Phase 3, which is empty.
  const empty = goals.map((goal) => (goal.value === 'undecided' ? { ...goal, startPhase: 3 } : goal));
  assert.deepStrictEqual(publicQuestionnaire([topics[0]], empty).tracks.map((track) => track.value), ['job']);
  assert.match(validateSubmission(body('government'), [topics[0]], empty).error, /no questions/);
  assert.match(validateSubmission(body('undecided'), [topics[0]], empty).error, /no questions/);
});

test('"Other": a typed goal is kept only with "Not sure yet", trimmed and at most 150 characters', () => {
  const body = (goalTrack, goalOther) => ({ profile: { goalTrack, goalOther, usedComputer: true }, answers: { docs: { rating: 1 }, forms: { rating: 2 } } });
  assert.strictEqual(validateSubmission(body('undecided', '  Become a nurse '), topics, goals).value.profile.goalOther, 'Become a nurse');
  assert.strictEqual(validateSubmission(body('undecided', '   '), topics, goals).value.profile.goalOther, null);
  assert.strictEqual(validateSubmission(body('job', 'Become a nurse'), topics, goals).value.profile.goalOther, null, 'a normal goal ignores it');
  assert.match(validateSubmission(body('undecided', 'x'.repeat(151)), topics, goals).error, /150/);
  assert.deepStrictEqual(publicQuestionnaire(topics, goals).tracks.map((track) => track.undecided), [false, false, true]);
});

test('a goal the admin removed is refused', () => {
  const body = (goalTrack) => ({ profile: { goalTrack, usedComputer: true }, answers: { docs: { rating: 1 }, forms: { rating: 2 } } });
  assert.ok(validateSubmission(body('government'), topics, goals).value);
  assert.match(validateSubmission(body('business'), topics, goals).error, /main objective/);
});

test('knowing everything the objective asks moves them up to the next phase', () => {
  // "job" asks about Docs and Sheets only.
  const t = (slug, phase, needs = []) => ({ ...topic(slug, ['docs', 'sheets'].includes(slug) ? ['job'] : [], phase), needs });
  const all = [t('docs', 1), t('sheets', 1), t('freelance', 2), t('upwork', 2, ['freelance']), t('ads', 3)];
  const withIds = all.map((item, index) => ({ ...item, moduleId: index + 1 }));
  const answers = (ratings) => ({ profile: { goalTrack: 'job', usedComputer: true }, answers: { docs: { rating: ratings[0] }, sheets: { rating: ratings[1] } } });

  const results = scoreSubmission(validateSubmission(answers([2, 2]), withIds, goals).value, withIds, goals);
  assert.deepStrictEqual(results.map((r) => [r.slug, r.outcome]), [
    ['docs', 'refresher'], ['sheets', 'refresher'],
    ['freelance', 'active'], ['upwork', 'next_up'],
  ], 'Phase 2 only (not Phase 3); a prerequisite in the group comes first');
  assert.ok(results[2].movedUp && results[2].reason.includes('Phase 2'));

  const someToLearn = scoreSubmission(validateSubmission(answers([2, 1]), withIds, goals).value, withIds, goals);
  assert.ok(!someToLearn.some((r) => r.movedUp), 'something to learn: no moving up');

  const lastPhase = [t('docs', 3), t('sheets', 3), t('extra', 1)].map((item, index) => ({ ...item, moduleId: index + 1 }));
  const past = scoreSubmission(validateSubmission(answers([2, 2]), lastPhase, goals).value, lastPhase, goals);
  assert.deepStrictEqual(past.filter((r) => r.movedUp).map((r) => r.slug), ['extra'], 'no higher phase: other offered modules');

  const onlyThese = [t('docs', 1), t('sheets', 1)].map((item, index) => ({ ...item, moduleId: index + 1 }));
  const nothingLeft = scoreSubmission(validateSubmission(answers([2, 2]), onlyThese, goals).value, onlyThese, goals);
  assert.deepStrictEqual(nothingLeft.map((r) => r.outcome), ['refresher', 'refresher'], 'nothing else offered: no topics');
});

test('a module asks all its criteria wherever it is asked; its capability is their weighted average', () => {
  // Sheets has two criteria; "government" is ticked on no module, so it's not offered.
  const sheets = {
    ...topic('sheets', ['job']),
    criteria: [
      { prompt: 'Add up a column', weight: 3, criteria: ['Never used SUM', 'With a guide', 'Types =SUM myself'] },
      { prompt: 'Make a chart', weight: 1, criteria: null },
    ],
  };
  const withIds = [{ ...topic('docs', ['job']), moduleId: 1 }, { ...sheets, moduleId: 2 }, { ...topic('forms', [], 2), moduleId: 3 }];
  const q = publicQuestionnaire(withIds, goals);
  const job = q.tracks.find((track) => track.value === 'job');
  assert.deepStrictEqual(job.rows, [
    { slug: 'docs', prompt: 'Do docs', criteria: null, weight: 1, index: 0 },
    { slug: 'sheets', prompt: 'Add up a column', criteria: ['Never used SUM', 'With a guide', 'Types =SUM myself'], weight: 3, index: 0 },
    { slug: 'sheets', prompt: 'Make a chart', criteria: null, weight: 1, index: 1 },
  ], 'module by module, each criterion with its weight and what its answers mean (or null)');
  assert.deepStrictEqual(job.shows, ['docs', 'sheets'], 'modules in the training design order');
  assert.ok(!q.tracks.some((track) => track.value === 'government'), 'nothing to ask: not offered');
  assert.deepStrictEqual(q.tracks.find((track) => track.value === 'undecided').rows.map((row) => row.prompt), ['Do docs', 'Add up a column', 'Make a chart'], '"Not sure yet" asks the same criteria');

  const body = (sheetsAnswer) => ({ profile: { goalTrack: 'job', usedComputer: true }, answers: { docs: { ratings: [2] }, sheets: sheetsAnswer } });
  assert.match(validateSubmission(body({ ratings: [2] }), withIds, goals).error, /Make a chart/, 'every criterion needs a rating');
  const ok = validateSubmission(body({ ratings: [2, 1] }), withIds, goals).value;
  assert.deepStrictEqual(ok.answers, { docs: { rating: 2 }, sheets: { ratings: [2, 1] } });
  const [docs, heavy] = scoreSubmission(ok, withIds, goals);
  assert.strictEqual(docs.level, 2, 'one criterion "On my own": known');
  assert.strictEqual(heavy.level, 1.75, 'weighted average: (2 × 3 + 1 × 1) / 4');
  assert.strictEqual(heavy.selfScore, 1.75);
  assert.deepStrictEqual(heavy.breakdown, [
    { prompt: 'Add up a column', weight: 3, rating: 2 },
    { prompt: 'Make a chart', weight: 1, rating: 1 },
  ], 'each criterion with its answer and weight, for the capability shown to people');
  assert.strictEqual(heavy.outcome, 'active', 'still not known: one criterion is not "On my own"');
  const flipped = withIds.map((item) => (item.slug === 'sheets' ? { ...item, criteria: item.criteria.map((c) => ({ ...c, weight: c.prompt === 'Make a chart' ? 3 : 1 })) } : item));
  assert.strictEqual(scoreSubmission(ok, flipped, goals)[1].level, 1.25, 'the heavier criterion decides more');
});

test('once its prerequisites are done, a next-up topic says it waits only for a free slot', () => {
  assert.strictEqual(prerequisitesDoneReason('Earn a certificate in Basic Computer Operation first to unlock this topic.'), 'Starts when you finish one of your current topics (up to 4 at a time).');
  assert.strictEqual(prerequisitesDoneReason('Moved up. Earn certificates in A and B first to unlock this topic. Spoken check.'), 'Moved up. Starts when you finish one of your current topics (up to 4 at a time). Spoken check.');
  assert.strictEqual(prerequisitesDoneReason('Starts once you can do Basic Computer Operation with help.'), 'Starts when you finish one of your current topics (up to 4 at a time).', 'updates saved legacy wording too');
  assert.strictEqual(prerequisitesDoneReason('Comes after the topics for your main goal.'), 'Comes after the topics for your main goal.');
});

test('a topic that now waits on a prerequisite says so and keeps the module note', () => {
  assert.strictEqual(waitingReason('Your specialist will confirm your English level.', ['Basic Computer Operation']), 'Earn a certificate in Basic Computer Operation first to unlock this topic. Your specialist will confirm your English level.');
  assert.strictEqual(waitingReason(null, ['A', 'B']), 'Earn certificates in A and B first to unlock this topic.');
  assert.strictEqual(waitingReason('Starts when you finish one of your current topics (up to 4 at a time).', ['A']), 'Earn a certificate in A first to unlock this topic.');
});

// A learner's topic as syncNextUpTopics reads it: next up, not known yet.
const learnerTopic = (id, slug, extra) => ({ id, slug, title: slug.toUpperCase(), learning_status: 'next_up', status_reason: null, assignment_status: null, offered: 1, level: 0, ...extra });

test('a next-up topic waits while what it needs, or what that needs, is not known yet', () => {
  const needs = new Map([['b', ['a']], ['c', ['b']]]);
  // B can be done with help but waits on A, so C waits on B too.
  const waiting = planNextUp([learnerTopic(1, 'a', { learning_status: 'active' }), learnerTopic(2, 'b', { level: 1 }), learnerTopic(3, 'c')], needs);
  assert.deepStrictEqual(waiting.promoted, []);
  assert.deepStrictEqual(waiting.updates.find((update) => update.id === 3), { id: 3, status: 'next_up', reason: 'Earn a certificate in B first to unlock this topic.' });
  // A finished: B starts, and so does C (B can be done with help).
  assert.deepStrictEqual(planNextUp([learnerTopic(1, 'a', { learning_status: 'completed' }), learnerTopic(2, 'b', { level: 1 }), learnerTopic(3, 'c')], needs).promoted, ['b', 'c']);
});

test('with no free slot a ready topic only changes its note; a topic applied to keeps going', () => {
  const needs = new Map([['e', ['a']]]);
  const busy = [1, 2, 3, 4].map((id) => learnerTopic(id, `t${id}`, { learning_status: 'active' }));
  const ready = learnerTopic(5, 'e', { status_reason: 'Starts once you can do A with help.' });
  assert.deepStrictEqual(planNextUp([...busy, learnerTopic(6, 'a', { learning_status: 'completed' }), ready], needs), {
    updates: [{ id: 5, status: null, reason: 'Starts when you finish one of your current topics (up to 4 at a time).' }],
    promoted: [],
  });
  // The admin adds A to Needs first after the learner applied for E.
  const applied = learnerTopic(7, 'e', { learning_status: 'active', assignment_status: 'assigned' });
  assert.deepStrictEqual(planNextUp([learnerTopic(6, 'a', { learning_status: 'active' }), applied], needs).updates, []);
});
