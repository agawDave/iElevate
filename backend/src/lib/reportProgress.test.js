const test = require('node:test');
const assert = require('node:assert');
const { progressStep, attentionReason } = require('./reportProgress');

const now = Date.parse('2026-11-30T12:00:00Z');
const daysAgo = (days) => new Date(now - days * 24 * 60 * 60 * 1000);

test('the step follows the module: waiting, pre-test, materials, post-test, certified', () => {
  assert.strictEqual(progressStep({ status: 'pending' }), 'waiting');
  assert.strictEqual(progressStep({ status: 'assigned' }), 'preTest');
  assert.strictEqual(progressStep({ status: 'assigned', preTestTaken: true }), 'materials');
  assert.strictEqual(progressStep({ status: 'assigned', preTestTaken: true, postTestOpenedAt: daysAgo(1) }), 'postTest');
  assert.strictEqual(progressStep({ status: 'assigned', postTestOpenedAt: daysAgo(1), completedAt: daysAgo(0) }), 'certified');
});

test('needs attention: waiting over 7 days, post-test not marked, or 14 days without activity', () => {
  assert.deepStrictEqual(attentionReason({ step: 'waiting', appliedAt: daysAgo(9) }, now), { reason: 'waiting', days: 9 });
  assert.strictEqual(attentionReason({ step: 'waiting', appliedAt: daysAgo(3) }, now), null);
  assert.deepStrictEqual(attentionReason({ step: 'postTest', postTestTaken: true, lastActivityAt: daysAgo(1) }, now), { reason: 'not_marked', days: null });
  // The latest of the last action and the day they were accepted counts.
  assert.deepStrictEqual(attentionReason({ step: 'materials', assignedAt: daysAgo(30), lastActivityAt: daysAgo(16) }, now), { reason: 'inactive', days: 16 });
  assert.strictEqual(attentionReason({ step: 'preTest', assignedAt: daysAgo(2), lastActivityAt: daysAgo(20) }, now), null);
  assert.strictEqual(attentionReason({ step: 'certified', postTestTaken: true }, now), null);
});
