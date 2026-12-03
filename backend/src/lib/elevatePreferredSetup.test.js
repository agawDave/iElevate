const test = require('node:test');
const assert = require('node:assert');
const { fitsFreeTime, describeSlots, evaluateMatch, AVAILABILITY_SLOTS } = require('./elevatePreferredSetup');

// 2026-11-25 is a Wednesday. Times are Philippine time (+08:00).
const at = (time) => new Date(`2026-11-25T${time}:00+08:00`);

test('a session must fit inside one free block', () => {
  const slots = ['wed-morning', 'wed-evening'];
  assert.ok(fitsFreeTime(slots, at('08:00'), at('12:00')));
  assert.ok(fitsFreeTime(slots, at('19:30'), at('21:00')));
  assert.ok(!fitsFreeTime(slots, at('11:30'), at('12:30')), 'runs past the morning');
  assert.ok(!fitsFreeTime(slots, at('14:00'), at('15:00')), 'afternoon is not free');
  assert.ok(!fitsFreeTime(['thu-morning'], at('09:00'), at('10:00')), 'wrong day');
  assert.ok(!fitsFreeTime([], at('09:00'), at('10:00')), 'no free times set');
});

test('free times read short when a whole block or the whole week is free', () => {
  assert.strictEqual(describeSlots(['mon-morning', 'wed-morning', 'sat-afternoon']), 'Mon and Wed mornings, Sat afternoon');
  const everyEvening = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => `${day}-evening`);
  assert.strictEqual(describeSlots(['mon-morning', ...everyEvening]), 'Mon morning, every evening');
  assert.strictEqual(describeSlots(AVAILABILITY_SLOTS), 'every day, all day');
});

test('setup match: mode 30, schedule 50 x shared share of free times, distance 20 when face to face', () => {
  const place = { country: 'Philippines', area: 'Cebu', city: 'Cebu City' };
  const learner = {
    ...place, barangay: 'Lahug', learningModes: ['face_to_face', 'online'],
    availability: ['mon-morning', 'tue-morning', 'wed-morning', 'thu-morning'],
    deviceAccess: 'smartphone', internetAccess: 'stable',
  };
  const specialist = { ...place, barangay: 'Mabolo', learningModes: ['face_to_face'], availability: ['mon-morning', 'tue-morning', 'sat-evening'] };
  const match = evaluateMatch(learner, specialist);
  // 30 + 50 x 2/4 + 10 (same city) = 65 of 100.
  assert.strictEqual(match.score, 65);
  assert.deepStrictEqual(match.setup.items.map((item) => [item.key, item.points, item.max]), [['mode', 30, 30], ['schedule', 25, 50], ['distance', 10, 20]]);

  // Online only, on slow internet: mode is halved and distance doesn't count (out of 80).
  const online = evaluateMatch({ ...learner, internetAccess: 'slow' }, { ...specialist, learningModes: ['online'] });
  assert.strictEqual(online.score, Math.round(((15 + 25) / 80) * 100));
  assert.deepStrictEqual(online.setup.items.map((item) => item.key), ['mode', 'schedule']);

  // A shared mode and a shared free time stay required.
  assert.strictEqual(evaluateMatch(learner, { ...specialist, learningModes: ['radio'] }).blocker, 'mode');
  assert.strictEqual(evaluateMatch(learner, { ...specialist, availability: ['sun-evening'] }).blocker, 'schedule');
});