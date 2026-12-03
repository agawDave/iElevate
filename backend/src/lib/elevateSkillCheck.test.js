const test = require('node:test');
const assert = require('node:assert');
const { publicQuestionnaire, validateSubmission, scoreSubmission } = require('./elevateSkillCheck');

const goals = [
  { value: 'job', label: 'Get hired', startPhase: null },
  { value: 'government', label: 'Get a government job', startPhase: null },
  { value: 'undecided', label: 'Not sure yet', startPhase: 1 },
];
const topic = (slug, topicGoals, phase = 1) => ({ code: slug, slug, title: slug, phase: `ELEVATE Phase ${phase}`, task: `Do ${slug}`, goals: topicGoals, needs: [], computerBased: false, foundation: false });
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
  const t = (slug, phase, needs = []) => ({ ...topic(slug, [], phase), needs });
  const all = [t('docs', 1), t('sheets', 1), t('freelance', 2), t('upwork', 2, ['freelance']), t('ads', 3)];
  const questions = new Map([['job', [{ moduleId: 1, prompt: 'Write a letter' }, { moduleId: 2, prompt: 'Add up a column' }]]]);
  const withIds = all.map((item, index) => ({ ...item, moduleId: index + 1 }));
  const answers = (ratings) => ({ profile: { goalTrack: 'job', usedComputer: true }, answers: { docs: { rating: ratings[0] }, sheets: { rating: ratings[1] } } });

  const results = scoreSubmission(validateSubmission(answers([2, 2]), withIds, goals, questions).value, withIds, goals, questions);
  assert.deepStrictEqual(results.map((r) => [r.slug, r.outcome]), [
    ['docs', 'refresher'], ['sheets', 'refresher'],
    ['freelance', 'active'], ['upwork', 'next_up'],
  ], 'Phase 2 only (not Phase 3); a prerequisite in the group comes first');
  assert.ok(results[2].movedUp && results[2].reason.includes('Phase 2'));

  const someToLearn = scoreSubmission(validateSubmission(answers([2, 1]), withIds, goals, questions).value, withIds, goals, questions);
  assert.ok(!someToLearn.some((r) => r.movedUp), 'something to learn: no moving up');

  const lastPhase = [t('docs', 3), t('sheets', 3), t('extra', 1)].map((item, index) => ({ ...item, moduleId: index + 1 }));
  const past = scoreSubmission(validateSubmission(answers([2, 2]), lastPhase, goals, questions).value, lastPhase, goals, questions);
  assert.deepStrictEqual(past.filter((r) => r.movedUp).map((r) => r.slug), ['extra'], 'no higher phase: other offered modules');

  const onlyThese = [t('docs', 1), t('sheets', 1)].map((item, index) => ({ ...item, moduleId: index + 1 }));
  const nothingLeft = scoreSubmission(validateSubmission(answers([2, 2]), onlyThese, goals, questions).value, onlyThese, goals, questions);
  assert.deepStrictEqual(nothingLeft.map((r) => r.outcome), ['refresher', 'refresher'], 'nothing else offered: no topics');
});

test('each main objective asks its own questions; several about one module are averaged', () => {
  const withIds = [{ ...topic('docs', []), moduleId: 1 }, { ...topic('sheets', []), moduleId: 2 }, { ...topic('forms', [], 2), moduleId: 3 }];
  // "job" asks two things about Sheets and one about Docs (in the admin's order);
  // "government" asks about a hidden or finished module only, so it's not offered.
  const questions = new Map([
    ['job', [
      { moduleId: 2, prompt: 'Add up a column', criteria: ['Never used SUM', 'With a guide', 'Types =SUM myself'] },
      { moduleId: 1, prompt: 'Write a letter' },
      { moduleId: 2, prompt: 'Make a chart' },
    ]],
    ['government', [{ moduleId: 99, prompt: 'Fill in a form' }]],
  ]);
  const q = publicQuestionnaire(withIds, goals, questions);
  const job = q.tracks.find((track) => track.value === 'job');
  assert.deepStrictEqual(job.rows, [
    { slug: 'sheets', prompt: 'Add up a column', criteria: ['Never used SUM', 'With a guide', 'Types =SUM myself'], weight: 1, index: 0 },
    { slug: 'docs', prompt: 'Write a letter', criteria: null, weight: 1, index: 0 },
    { slug: 'sheets', prompt: 'Make a chart', criteria: null, weight: 1, index: 1 },
  ], 'each question carries what its answers mean (or null)');
  assert.deepStrictEqual(job.shows, ['docs', 'sheets'], 'modules in the training design order');
  assert.ok(!q.tracks.some((track) => track.value === 'government'), 'nothing to ask: not offered');
  assert.deepStrictEqual(q.tracks.find((track) => track.value === 'undecided').rows.map((row) => row.prompt), ['Do docs', 'Do sheets'], '"Not sure yet" asks each module\'s own task');

  const body = (sheets) => ({ profile: { goalTrack: 'job', usedComputer: true }, answers: { docs: { ratings: [2] }, sheets } });
  assert.match(validateSubmission(body({ ratings: [2] }), withIds, goals, questions).error, /Make a chart/, 'every question needs a rating');
  const ok = validateSubmission(body({ ratings: [2, 1] }), withIds, goals, questions).value;
  assert.deepStrictEqual(ok.answers, { docs: { rating: 2 }, sheets: { ratings: [2, 1] } });
  const [docs, sheets] = scoreSubmission(ok, withIds, goals, questions);
  assert.strictEqual(docs.level, 2, 'one question "On my own": known');
  assert.strictEqual(sheets.level, 1.5, 'averaged: not every question "On my own", so still to learn');
  assert.strictEqual(sheets.outcome, 'active');

  // The admin's weights: "Add up a column" (On my own) counts 3, "Make a chart" (With help) 1.
  const weighted = new Map([['job', [
    { moduleId: 2, prompt: 'Add up a column', weight: 3 },
    { moduleId: 1, prompt: 'Write a letter' },
    { moduleId: 2, prompt: 'Make a chart', weight: 1 },
  ]]]);
  const [, heavy] = scoreSubmission(ok, withIds, goals, weighted);
  assert.strictEqual(heavy.level, 1.75, 'weighted average: (2 × 3 + 1 × 1) / 4');
  assert.strictEqual(heavy.selfScore, 1.75);
  const flipped = new Map([['job', weighted.get('job').map((question) => ({ ...question, weight: question.prompt === 'Make a chart' ? 3 : 1 }))]]);
  assert.strictEqual(scoreSubmission(ok, withIds, goals, flipped)[1].level, 1.25, 'the heavier question decides more');
  assert.strictEqual(heavy.outcome, 'active', 'still not known: one question is not "On my own"');
});
