// ELEVATE pre-assessment (the training designs' "Orientation, Pre-test,
// Profiling"): one general list for every beneficiary. Their main objective
// (a "goal" in the code and database), whether they've used a computer, and
// the criteria of each module asked under that objective, each rated Never /
// With help / On my own. A module's ratings, averaged with the criteria's
// weights, are its capability, which decides whether they learn it.
//
// The modules come from the training design (every visible module of every
// phase), which the admin manages (lib/programPhases.js): each module has its
// criteria, the main objectives it's asked under, its prerequisites, and a few
// options. `topics` below is that list:
// { code, moduleId, slug, title, phase, skillId, criteria, goals, needs, computerBased, foundation, note }.
const { phaseNumber } = require('./programPhases');

const RATING_SCALE = [
  { value: 0, label: 'Never' },
  { value: 1, label: 'With help' },
  { value: 2, label: 'On my own' },
];

// Rating -> level on the 0-3 scale the bands, matching and results use.
const LEVEL_FOR_RATING = [0, 1.0, 2.0];

// The beneficiary's main objective decides what's asked: the modules asked
// under it, each with all its criteria. The objectives ({ value, label,
// startPhase }) are the admin's (loadGoals in lib/programPhases.js). "Not sure
// yet" has a startPhase instead: it asks about every module of that phase (or
// the next phase, once those are all finished), or of every phase when it's 0.

// Phases 2 and 3 reported scheduling conflicts and overload, so only a few
// topics are matched at once; the rest wait as next up.
const ACTIVE_TOPIC_LIMIT = 4;
const SLOT_REASON = `Starts when you finish one of your current topics (up to ${ACTIVE_TOPIC_LIMIT} at a time).`;
const WAIT_SENTENCE = /(?:Starts once you can do .+? with help\.|Earn (?:a )?certificates? in .+? first to unlock this topic\.)/;
const waitReason = (titles) => `Earn ${titles.length === 1 ? 'a certificate' : 'certificates'} in ${joinTitles(titles)} first to unlock this topic.`;
// A next-up topic whose prerequisites are done waits only for a free slot.
const prerequisitesDoneReason = (reason) => String(reason || '').replace(WAIT_SENTENCE, SLOT_REASON);
// A topic that now waits on prerequisites (the admin added them later); keeps the module's note.
const waitingReason = (reason, titles) => [waitReason(titles), String(reason || '').replace(WAIT_SENTENCE, '').replace(SLOT_REASON, '').trim()].filter(Boolean).join(' ');

// Which of a learner's topics start or wait now, so nobody retakes the
// pre-assessment. `rows` are their topics in training-design order ({ id, slug,
// title, learning_status, status_reason, assignment_status, offered, level });
// `prerequisites` is Map slug -> [slugs]. As its note says, a topic waits only on
// prerequisites the learner couldn't do with help and hasn't finished yet:
//   - an open topic not applied to yet waits as next up, and a next-up one
//     names what it waits on now (the admin may have changed Needs first);
//     one applied to or being learned keeps going
//   - next-up topics offered this year start until the active-topic limit
// Returns { updates: [{ id, status, reason }] (status null: only the note), promoted: [slugs] }.
function planNextUp(rows, prerequisites) {
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  // A need also holds back while it waits on its own needs (the training
  // design refuses circles, so this ends).
  const holdsBack = (slug) => {
    const need = bySlug.get(slug);
    return Boolean(need) && need.learning_status !== 'completed'
      && (!(Number(need.level) >= 1.0) || (prerequisites.get(slug) || []).some(holdsBack));
  };
  const waitsOn = (row) => (prerequisites.get(row.slug) || []).filter(holdsBack);
  const statusOf = new Map(rows.map((row) => [row, row.learning_status || 'active']));
  const updates = [];
  for (const row of rows) {
    const status = statusOf.get(row);
    if (status === 'completed' || (status === 'active' && ['pending', 'assigned'].includes(row.assignment_status))) continue;
    const waitsFor = waitsOn(row);
    if (!waitsFor.length) continue;
    const reason = waitingReason(row.status_reason, waitsFor.map((slug) => bySlug.get(slug).title));
    if (status === 'next_up' && reason === row.status_reason) continue;
    updates.push({ id: row.id, status: 'next_up', reason });
    statusOf.set(row, 'next_up');
  }
  let active = rows.filter((row) => statusOf.get(row) === 'active').length;
  const promoted = [];
  for (const row of rows) {
    if (statusOf.get(row) !== 'next_up' || !Number(row.offered) || waitsOn(row).length) continue;
    if (active >= ACTIVE_TOPIC_LIMIT) {
      // Its prerequisites are done; don't keep saying it waits for them.
      const reason = prerequisitesDoneReason(row.status_reason);
      if (reason !== (row.status_reason || '')) updates.push({ id: row.id, status: null, reason });
      continue;
    }
    updates.push({ id: row.id, status: 'active', reason: null });
    active += 1;
    promoted.push(row.slug);
  }
  return { updates, promoted };
}

const BANDS = [
  { band: 'beginner', below: 1.0, proficiency: 'beginner', label: 'Beginner' },
  { band: 'developing', below: 2.0, proficiency: 'intermediate', label: 'Developing' },
  { band: 'proficient', below: 2.5, proficiency: 'advanced', label: 'Proficient' },
  { band: 'strong', below: Infinity, proficiency: 'expert', label: 'Strong' },
];

const PROFILE_OPTIONS = {
  sex: ['female', 'male', 'prefer_not_to_say'],
  workStatus: ['unemployed', 'employed', 'self_employed', 'student'],
};

function bandFor(level) {
  return BANDS.find((entry) => level < entry.below);
}

// What an objective asks: { topics, rows }. topics are the modules it checks,
// in the training design's order (scoring and matching use that order); rows
// are their criteria, module by module, { slug, prompt, criteria, weight, index }
// (criteria: what each answer means, [never, with help, on my own] or null;
// weight: how much it counts toward the module's capability, 1 to 5; index:
// the criterion's place in the module's list).
function askedFor(goalTrack, topics, goals) {
  const goal = goals.find((item) => item.value === goalTrack);
  if (!goal) return { topics: [], rows: [] };
  let asked;
  if (goal.startPhase !== null) {
    asked = topics;
    if (goal.startPhase !== 0) {
      const first = Math.min(...topics.map((topic) => phaseNumber(topic.phase)).filter((phase) => phase >= goal.startPhase));
      asked = topics.filter((topic) => phaseNumber(topic.phase) === first);
    }
  } else {
    asked = topics.filter((topic) => topic.goals?.includes(goal.value));
  }
  asked = asked.filter((topic) => topic.criteria?.length);
  const rows = asked.flatMap((topic) => topic.criteria.map((item, index) => ({
    slug: topic.slug, prompt: item.prompt, criteria: item.criteria || null, weight: item.weight || 1, index,
  })));
  return { topics: asked, rows };
}

// The modules shown for an objective, in the training design's order.
function topicsForGoal(goalTrack, topics, goals) {
  return askedFor(goalTrack, topics, goals).topics;
}

// The questions asked about each module: Map slug -> [prompt, …].
function promptsBySlug(rows) {
  const bySlug = new Map();
  rows.forEach((row) => bySlug.set(row.slug, [...(bySlug.get(row.slug) || []), row.prompt]));
  return bySlug;
}

// Each module's question weights, in the same order as promptsBySlug: Map slug -> [weight, …].
function weightsBySlug(rows) {
  const bySlug = new Map();
  rows.forEach((row) => bySlug.set(row.slug, [...(bySlug.get(row.slug) || []), row.weight || 1]));
  return bySlug;
}

// The modules the learner rates: their objective's modules, minus computer modules
// when they have never used a computer (those start from the basics without being asked).
function topicsToCheck(usedComputer, topics, goalTrack, goals) {
  return topicsForGoal(goalTrack, topics, goals).filter((topic) => usedComputer || !topic.computerBased);
}

// One rating per question about a module: { ratings: [...] }, or { rating } when there's one.
function ratingsOf(answer, count) {
  if (Array.isArray(answer?.ratings)) return answer.ratings;
  if (answer?.rating !== undefined && count === 1) return [answer.rating];
  return [];
}

// The questionnaire as the learner sees it. An objective with nothing to ask
// (no modules yet, or "Not sure yet" starting from an empty phase) isn't offered.
function publicQuestionnaire(topics, goals) {
  return {
    ratingScale: RATING_SCALE,
    tracks: goals.map((goal) => {
      const asked = askedFor(goal.value, topics, goals);
      const shows = asked.topics.map((topic) => topic.slug);
      // "Not sure yet" also carries the answer "Specific objective", where they type their own.
      return { value: goal.value, label: goal.label, slugs: shows, shows, rows: asked.rows, undecided: goal.startPhase !== null };
    }).filter((track) => track.shows.length),
    activeTopicLimit: ACTIVE_TOPIC_LIMIT,
    topics: topics.map((topic) => ({
      code: topic.code,
      slug: topic.slug,
      title: topic.title,
      phase: topic.phase,
      computerBased: topic.computerBased,
      note: topic.note,
    })),
  };
}

function isIntInRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function validateSubmission(body, topics, goals) {
  const input = body || {};
  const profile = input.profile || {};
  const goal = goals.find((item) => item.value === profile.goalTrack);
  if (!goal) return { error: 'Choose your main objective for joining ELEVATE.' };
  // Nothing to ask would replace their topics with none.
  const asked = askedFor(profile.goalTrack, topics, goals);
  if (!asked.topics.length) return { error: 'This objective has no questions to ask yet. Choose another one.' };
  // A specific objective (typed) is saved with "Not sure yet", and asked about like it.
  const goalOther = typeof profile.goalOther === 'string' && goal.startPhase !== null ? profile.goalOther.trim() : '';
  if (goalOther.length > 150) return { error: 'Keep your specific objective to 150 characters.' };
  if (typeof profile.usedComputer !== 'boolean') return { error: 'Tell us whether you have used a computer before.' };

  const sex = profile.sex || null;
  if (sex && !PROFILE_OPTIONS.sex.includes(sex)) return { error: 'Choose a valid option for sex.' };
  const workStatus = profile.workStatus || null;
  if (workStatus && !PROFILE_OPTIONS.workStatus.includes(workStatus)) return { error: 'Choose a valid work status.' };
  const age = profile.age === undefined || profile.age === null || profile.age === '' ? null : Number(profile.age);
  if (age !== null && !isIntInRange(age, 12, 100)) return { error: 'Enter an age from 12 to 100.' };

  const answers = input.answers && typeof input.answers === 'object' ? input.answers : {};
  const cleanAnswers = {};
  const prompts = promptsBySlug(asked.rows);
  for (const topic of topicsToCheck(profile.usedComputer, topics, profile.goalTrack, goals)) {
    const asks = prompts.get(topic.slug);
    const ratings = ratingsOf(answers[topic.slug], asks.length);
    const missing = asks.findIndex((prompt, index) => !isIntInRange(ratings[index], 0, RATING_SCALE.length - 1));
    if (missing !== -1 || ratings.length !== asks.length) {
      return { error: `Answer every row, including “${asks[missing === -1 ? 0 : missing]}”.` };
    }
    // One question keeps the answer as before ({ rating }).
    cleanAnswers[topic.slug] = asks.length === 1 ? { rating: ratings[0] } : { ratings };
  }

  return {
    value: {
      profile: {
        goalTrack: profile.goalTrack,
        goalOther: goalOther || null,
        usedComputer: profile.usedComputer,
        sex,
        age,
        workStatus,
      },
      answers: cleanAnswers,
    },
  };
}

function joinTitles(titles) {
  if (titles.length <= 1) return titles.join('');
  return `${titles.slice(0, -1).join(', ')} and ${titles[titles.length - 1]}`;
}

// Level comes straight from the rating: Never 0, With help 1.0, On my own 2.0.
// A module's rating and level are the averages over its criteria weighted by
// each criterion's weight (the admin's 1 to 5), so it counts as known (2.0,
// capability 100%) only when every one is "On my own".
// Modules below 2.0 are learning topics, in the training design's order; the
// first four that aren't waiting on a prerequisite are active.
function scoreSubmission({ profile, answers }, topics, goals) {
  const asked = askedFor(profile.goalTrack, topics, goals);
  const shown = asked.topics;
  const prompts = promptsBySlug(asked.rows);
  const weights = weightsBySlug(asked.rows);
  const average = (values, weightsOf = values.map(() => 1)) => {
    const total = weightsOf.reduce((sum, weight) => sum + weight, 0);
    return Math.round((values.reduce((sum, value, index) => sum + value * weightsOf[index], 0) / total) * 100) / 100;
  };
  const titleOf = (slug) => topics.find((topic) => topic.slug === slug)?.title || slug;

  const scored = shown.map((topic) => {
    const answer = answers[topic.slug];
    if (!answer) {
      return {
        slug: topic.slug, skipped: true, selfScore: null, checkCorrect: null, checkTotal: 0, level: 0, flagged: false, answers: null, breakdown: null,
      };
    }
    const asks = prompts.get(topic.slug) || [];
    const ratings = ratingsOf(answer, asks.length);
    // Older answers can have fewer ratings than questions now: those count equally.
    const known = weights.get(topic.slug) || [];
    const weightsOf = ratings.map((rating, index) => (ratings.length === known.length ? known[index] : 1));
    return {
      slug: topic.slug,
      skipped: false,
      selfScore: average(ratings, weightsOf),
      checkCorrect: null,
      checkTotal: 0,
      level: average(ratings.map((rating) => LEVEL_FOR_RATING[rating]), weightsOf),
      flagged: false,
      answers: answer,
      // Each question's answer and weight, so results can show how the readiness was computed.
      breakdown: ratings.map((rating, index) => ({ prompt: asks[index] || '', weight: weightsOf[index], rating })),
    };
  });

  const levelBySlug = new Map(scored.map((entry) => [entry.slug, entry.level]));
  // Modules the learner answered "Never" (not skipped ones, which start from the basics anyway).
  const answeredNever = new Set(scored.filter((entry) => entry.selfScore === 0).map((entry) => entry.slug));
  let activeCount = 0;
  const results = scored.map((entry, index) => {
    const topic = shown[index];
    const band = bandFor(entry.level);
    // A foundation module is still recommended when rated "On my own" if a
    // module built only on it was answered "Never" (e.g. Basic Computer
    // Operation for Google Document, Slides or Spreadsheet).
    const neverBuiltOn = topic.foundation
      ? shown.filter((other) => other.needs.length === 1 && other.needs[0] === topic.slug && answeredNever.has(other.slug)).map((other) => other.slug)
      : [];
    let outcome;
    let reason;
    if (entry.level >= 2.0 && neverBuiltOn.length) {
      const why = `Recommended because you answered Never for ${joinTitles(neverBuiltOn.map(titleOf))}, which ${neverBuiltOn.length === 1 ? 'builds' : 'build'} on it.`;
      if (activeCount < ACTIVE_TOPIC_LIMIT) {
        outcome = 'active';
        activeCount += 1;
        reason = why;
      } else {
        outcome = 'next_up';
        reason = `${why} ${SLOT_REASON}`;
      }
    } else if (entry.level >= 2.0) {
      outcome = 'refresher';
      reason = 'You can already do this on your own. A refresher is optional.';
    } else {
      const unmet = topic.needs.filter((slug) => levelBySlug.has(slug) && levelBySlug.get(slug) < 1.0);
      if (unmet.length) {
        outcome = 'next_up';
        reason = waitReason(unmet.map(titleOf));
      } else if (activeCount < ACTIVE_TOPIC_LIMIT) {
        outcome = 'active';
        activeCount += 1;
        reason = entry.skipped ? 'Starts from the basics because you haven’t used a computer yet.' : null;
      } else {
        outcome = 'next_up';
        reason = SLOT_REASON;
      }
    }
    // The module's own note for beneficiaries (e.g. the spoken English check).
    if (topic.note && outcome !== 'refresher' && !entry.skipped) {
      reason = [reason, topic.note].filter(Boolean).join(' ');
    }
    return {
      ...entry,
      code: topic.code,
      skillId: topic.skillId,
      title: topic.title,
      phase: topic.phase,
      onGoal: true,
      band: band.band,
      bandLabel: band.label,
      proficiency: band.proficiency,
      outcome,
      reason,
    };
  });

  // Everything asked was "On my own": nothing to learn would leave them with no
  // topics, so they move up a level instead.
  if (results.length && !results.some((result) => ['active', 'next_up'].includes(result.outcome))) {
    return [...results, ...nextLevel(shown, topics)];
  }
  return results;
}

// The next level for someone who already knows every module they were asked
// about: the next phase's modules they weren't asked about (finished ones are
// already left out of `topics`), or, past the last phase, any other offered
// modules. They start from the basics: the first four are active, the rest
// next up, and one waits while a prerequisite in the same group comes first.
function nextLevel(asked, topics) {
  const askedSlugs = new Set(asked.map((topic) => topic.slug));
  const rest = topics.filter((topic) => !askedSlugs.has(topic.slug));
  if (!rest.length) return [];
  const highestAsked = Math.max(...asked.map((topic) => phaseNumber(topic.phase)));
  const higher = rest.map((topic) => phaseNumber(topic.phase)).filter((phase) => phase > highestAsked);
  const nextPhase = higher.length ? Math.min(...higher) : null;
  const picked = nextPhase === null ? rest : rest.filter((topic) => phaseNumber(topic.phase) === nextPhase);
  const why = nextPhase === null
    ? 'You can already do everything your main objective asks about, so ELEVATE gives you other topics to grow into.'
    : `You can already do everything your main objective asks about, so you move up to Phase ${nextPhase}.`;
  const pickedSlugs = new Set(picked.map((topic) => topic.slug));
  const band = bandFor(0);
  let active = 0;
  return picked.map((topic) => {
    // A prerequisite in this same group is learned first.
    const waitsFor = topic.needs.filter((slug) => pickedSlugs.has(slug));
    let outcome;
    let reason = why;
    if (waitsFor.length) {
      outcome = 'next_up';
      reason = `${why} ${waitReason(waitsFor.map((slug) => picked.find((item) => item.slug === slug).title))}`;
    } else if (active < ACTIVE_TOPIC_LIMIT) {
      outcome = 'active';
      active += 1;
    } else {
      outcome = 'next_up';
      reason = `${why} ${SLOT_REASON}`;
    }
    return {
      slug: topic.slug,
      skipped: true,
      movedUp: true,
      selfScore: null,
      checkCorrect: null,
      checkTotal: 0,
      level: 0,
      flagged: false,
      answers: null,
      code: topic.code,
      skillId: topic.skillId,
      title: topic.title,
      phase: topic.phase,
      onGoal: false,
      band: band.band,
      bandLabel: band.label,
      proficiency: band.proficiency,
      outcome,
      reason,
    };
  });
}

module.exports = {
  ACTIVE_TOPIC_LIMIT,
  BANDS,
  prerequisitesDoneReason,
  waitingReason,
  planNextUp,
  publicQuestionnaire,
  validateSubmission,
  scoreSubmission,
};
