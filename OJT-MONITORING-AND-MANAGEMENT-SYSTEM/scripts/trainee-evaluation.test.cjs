const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../shared/traineeEvaluation.ts');
const ids = ['A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10'];
const all = value => Object.fromEntries(ids.map(id => [id, value]));

test('the criteria match the ICS practicum trainee form: 15 criteria worth 100 percent', async () => {
  const { TRAINEE_EVALUATION_SECTIONS, TRAINEE_CRITERIA } = await load();
  assert.equal(TRAINEE_CRITERIA.length, 15);
  assert.equal(TRAINEE_CRITERIA.reduce((sum, c) => sum + c.weight, 0), 100);
  assert.deepEqual(TRAINEE_EVALUATION_SECTIONS.map(s => s.criteria.length), [5, 10]);
  assert.deepEqual(TRAINEE_EVALUATION_SECTIONS.map(s => s.criteria[0].weight), [10, 5]);
});

test('all 5s is 100, all 1s is 20, and a missing rating counts as zero', async () => {
  const { scoreTraineeEvaluation } = await load();
  assert.equal(scoreTraineeEvaluation(all(5)), 100);
  assert.equal(scoreTraineeEvaluation(all(1)), 20);
  assert.equal(scoreTraineeEvaluation({ A1: 5 }), 10);
  assert.equal(scoreTraineeEvaluation({ B10: 5 }), 5);
});

test('ratings are rejected unless all 15 are whole numbers from 1 to 5', async () => {
  const { isValidTraineeRatings } = await load();
  assert.equal(isValidTraineeRatings(all(3)), true);
  const missing = all(3); delete missing.B10;
  assert.equal(isValidTraineeRatings(missing), false);
  assert.equal(isValidTraineeRatings({ ...all(3), A1: 0 }), false);
  assert.equal(isValidTraineeRatings({ ...all(3), A1: 6 }), false);
  assert.equal(isValidTraineeRatings({ ...all(3), A1: 2.5 }), false);
  assert.equal(isValidTraineeRatings({ ...all(3), A1: '4' }), false);
  assert.equal(isValidTraineeRatings({ ...all(3), Z9: 3 }), false);
  assert.equal(isValidTraineeRatings(null), false);
  assert.equal(isValidTraineeRatings([]), false);
});

test('legacy five-dimension scores are not mistaken for the new form', async () => {
  const { isTraineeFormScores } = await load();
  assert.equal(isTraineeFormScores({ technical_competence: 25, productivity_dependability: 16 }), false);
  assert.equal(isTraineeFormScores(null), false);
  assert.equal(isTraineeFormScores(all(10)), true);
});
