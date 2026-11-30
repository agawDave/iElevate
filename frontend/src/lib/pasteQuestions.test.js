// Run with: node --test src/lib/pasteQuestions.test.js (from frontend/)
import test from 'node:test';
import assert from 'node:assert';
import { leftoverText, readPastedQuestions } from './pasteQuestions.js';

const QUIZ = `1. Which part of the computer is called its "brain"?
a. Monitor
b. CPU (Central Processing Unit)
c. Keyboard
d. Printer
2. Which of the following is an input device?
a. Mouse
b. Speaker
c. Monitor
3. Which key deletes the letter before the cursor?
a. Delete
b. Backspace
c. Enter`;

const answers = (text) => readPastedQuestions(text).map((question) => question.problem || question.correctOption);

test('reads an answer key under a heading, one answer per line', () => {
  assert.deepStrictEqual(answers(`${QUIZ}\n\nAnswer Key:\n1. B\n2. A\n3. B`), [1, 0, 1]);
});

test('reads several answers on one line', () => {
  assert.deepStrictEqual(answers(`${QUIZ}\n\nANSWER KEY\n1. B   2. A   3. B`), [1, 0, 1]);
  assert.deepStrictEqual(answers(`${QUIZ}\n\nAnswers: 1-b, 2-a, 3-b`), [1, 0, 1]);
});

test('reads a key with no heading, and a letter followed by the answer', () => {
  assert.deepStrictEqual(answers(`${QUIZ}\n\n1. B. CPU (Central Processing Unit)\n2. A. Mouse\n3. B. Backspace`), [1, 0, 1]);
  assert.deepStrictEqual(answers(`${QUIZ}\n\n1) b\n2) a\n3) b`), [1, 0, 1]);
});

test('reads a key typed as a table (number and letter on separate lines)', () => {
  assert.deepStrictEqual(answers(`${QUIZ}\n\nAnswer Key\n1\nB\n2\nA\n3\nB`), [1, 0, 1]);
});

test("reads a key that carries on the questions' numbering", () => {
  assert.deepStrictEqual(answers(`${QUIZ}\n\nAnswer Key\n4. B\n5. A\n6. B`), [1, 0, 1]);
});

test('matches an answer written out in words to its choice', () => {
  assert.deepStrictEqual(answers(`${QUIZ}\n\nKey to Correction\n1. CPU (Central Processing Unit)\n2. Mouse\n3. Backspace`), [1, 0, 1]);
});

test('reads bare letters in order', () => {
  assert.deepStrictEqual(answers(`${QUIZ}\n\nAnswer Key\nB\nA\nB`), [1, 0, 1]);
});

test("a question missing from the key still says it has no answer, and the key isn't read as questions", () => {
  const read = readPastedQuestions(`${QUIZ}\n\nAnswer Key\n1. B\n2. A`);
  assert.strictEqual(read.length, 3);
  assert.deepStrictEqual(read.slice(0, 2).map((question) => question.correctOption), [1, 0]);
  assert.match(read[2].problem, /No correct answer/);
});

test('a question left in the box keeps its answer from the key', () => {
  const text = `1. Pick one\na. x\n\nAnswer Key\n1. A`;
  const [question] = readPastedQuestions(text);
  assert.match(question.problem, /Only 1 choice/);
  assert.strictEqual(leftoverText(text, [question]), '1. Pick one\na. x\nAnswer: a');
});

test('a sentence that starts with "Answers" is still a question', () => {
  const read = readPastedQuestions('1. Pick one\na. x\n*b. y\n\nAnswers to riddles are usually what?\na. Short\n*b. Long');
  assert.deepStrictEqual(read.map((question) => question.correctOption), [1, 1]);
});

test('quizzes with * marks and Answer lines still work', () => {
  assert.deepStrictEqual(answers('1. Pick\na. x\n*b. y\n\n2. Pick again\na. x\nb. y\nAnswer: a'), [1, 0]);
});
