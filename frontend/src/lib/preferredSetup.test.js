import test from 'node:test';
import assert from 'node:assert/strict';
import { freeDates, freeEndTimes } from './preferredSetup.js';

// Mon, Nov 30 2026 in Philippine time (UTC+8).
const at = (time) => Date.parse(`2026-11-30T${time}:00+08:00`);

test('lists the free days of the next 4 weeks, with their free blocks', () => {
  const days = freeDates(['mon-morning', 'mon-evening'], 60, 28, at('10:00'));
  assert.deepEqual(days.map((day) => day.value), ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21']);
  assert.equal(days[1].label, 'Mon, Dec 7 · Morning, Evening');
});

test('skips today once no session of this length still fits', () => {
  const days = freeDates(['mon-morning'], 60, 28, at('11:30'));
  assert.deepEqual(days.map((day) => day.value), ['2026-12-07', '2026-12-14', '2026-12-21']);
});

test('end times run from 30 minutes after the start to the end of its free block', () => {
  const ends = freeEndTimes(['mon-morning'], '2026-12-07', '10:30', at('10:00'));
  assert.deepEqual(ends.map((end) => end.value), ['11:00', '11:30', '12:00']);
  assert.equal(ends[2].label, '12:00 PM');
  assert.deepEqual(freeEndTimes(['mon-morning'], '2026-12-07', '13:00', at('10:00')), []);
});
