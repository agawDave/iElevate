const test = require('node:test');
const assert = require('node:assert');
const { faceToFaceDto, testedOut } = require('./moduleTests');

const row = (minutes, country = null, activityTotal = 0, activityReviewed = 0) => ({
  module_id: 95, beneficiary_id: 7, hours: 16, minutes, country, post_test_opened_at: null,
  activity_total: activityTotal, activity_reviewed: activityReviewed,
});

test('face-to-face minutes show as hours, to one decimal', () => {
  assert.strictEqual(faceToFaceDto(row(150)).hoursDone, 2.5);
  assert.strictEqual(faceToFaceDto(row(0)).hoursDone, 0);
});

test('beneficiaries outside the Philippines learn online only', () => {
  assert.strictEqual(faceToFaceDto(row(0, 'Japan')).onlineOnly, true);
  assert.strictEqual(faceToFaceDto(row(0, 'Philippines')).onlineOnly, false);
});

test('only a perfect pre-test tests out', () => {
  assert.ok(testedOut({ score: 10, total: 10 }));
  assert.ok(testedOut({ score: '5', total: '5' }), 'MySQL may return strings');
  assert.ok(!testedOut({ score: 9, total: 10 }));
  assert.ok(!testedOut({ score: 0, total: 0 }), 'an empty test is not perfect');
  assert.ok(!testedOut(null));
});

test('activities must all be submitted and reviewed before the post-test can be opened', () => {
  assert.ok(faceToFaceDto(row(0)).activitiesApproved, 'a topic with no activities has nothing to approve');
  assert.ok(!faceToFaceDto(row(0, null, 1, 0)).activitiesApproved, 'an activity with no reviewed output is not approved');
  assert.ok(!faceToFaceDto(row(0, null, 2, 1)).activitiesApproved, 'every activity must be reviewed');
  assert.ok(faceToFaceDto(row(0, null, 2, 2)).activitiesApproved);
});
