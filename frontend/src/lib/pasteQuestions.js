// Reads a quiz a specialist pasted from Word, Google Docs or a text file into
// multiple-choice questions, and says what's wrong with any it can't use.
//
//   1. Which function adds up a range of numbers?
//   a. AVERAGE
//   *b. SUM            <- a * marks the correct choice (before or after it)
//   c. COUNT
//   Answer: b          <- or an Answer line
//
// Blank lines don't matter (Word and Google Docs often add them): a new
// question starts on the first line after a question's choices.

export const MAX_PROMPT = 1000;
export const MAX_CHOICE = 190;

const NUM_RE = /^(?:q\s*)?(\d{1,3})\s*[.)]\s*(.+)$/i;
const ANSWER_RE = /^(?:correct\s+)?(?:answer|ans)\s*[:.\-–]\s*\(?([a-h])\b/i;
const CHOICE_RE = /^(\*\s*)?\(?([a-h])[.)]\s*(.*)$/i;
const MARK_END = /\s*(\*|✓|✔|\(correct\))\s*$/i;

export const samePrompt = (text) => text.toLowerCase().replace(/\s+/g, ' ').trim();

function readChoice(line) {
  const match = CHOICE_RE.exec(line);
  if (!match) return null;
  let text = match[3].trim();
  let marked = Boolean(match[1]);
  if (MARK_END.test(text)) { marked = true; text = text.replace(MARK_END, '').trim(); }
  if (text.startsWith('*')) { marked = true; text = text.slice(1).trim(); }
  return { letter: match[2].toLowerCase(), text, marked };
}

// An answer key after the questions: a heading like "Answer Key" (or the first
// "1. B" line), then one answer per question, by number.
//   Answer Key            1. B   2. A   3. C        1. B. CPU (Central Processing Unit)
//   1. B                  (several on a line)      2. Mouse  (the answer's own words)
const KEY_HEADING = /^(?:answer\s*key|answer\s*sheet|answers|correct\s+answers|key\s+(?:to\s+)?(?:correction|answers?))\b\s*[:.\-–]?\s*(.*)$/i;
const KEY_MANY = /(\d{1,3})\s*[.):\-–]?\s*\(?([a-h])\)?(?=[\s.,;)\-–]|$)/gi;
const KEY_ONE = /^(\d{1,3})\s*[.):\-–]?\s*(.+)$/;
const KEY_LETTER = /^\(?([a-h])\)?(?=[\s.):\-–]|$)/i;
const LONE_LETTER = /^\(?[a-h]\)?\.?$/i;
// "1. B", "1) b", "1. B. CPU", "1. B 2. A": a number, then a letter on its own.
const KEY_START = /^\d{1,3}\s*[.):\-–]?\s*\(?[a-h]\)?(?:[.)]|\s+\d|$)/i;

// One line of the key → [{ number, letter, text }], or null when it isn't one.
// number is null for a bare "B", which follows the line before it.
function readKeyLine(line) {
  // A number on its own, as in a key typed as a table: the letter is on the next line.
  const label = /^(\d{1,3})\s*[.):\-–]?$/.exec(line);
  if (label) return [{ number: Number(label[1]), letter: null, text: '', label: true }];
  const many = [...line.matchAll(KEY_MANY)];
  if (many.length > 1) return many.map((match) => ({ number: Number(match[1]), letter: match[2].toLowerCase(), text: '' }));
  const one = KEY_ONE.exec(line);
  if (one) {
    const rest = one[2].trim();
    return [{ number: Number(one[1]), letter: KEY_LETTER.exec(rest)?.[1].toLowerCase() || null, text: rest }];
  }
  if (LONE_LETTER.test(line)) return [{ number: null, letter: line.replace(/[^a-h]/gi, '').toLowerCase(), text: '' }];
  return null;
}

// Gives each question its answer from the key (keyAnswer, and answer unless
// the question has its own Answer line). An answer written out in words is
// matched to the choice with those words.
function applyKey(blocks, entries) {
  const unnumbered = blocks.every((block) => block.number == null);
  // A key that's part of the same Word list as the questions carries on their
  // numbering (21, 22, … after 20 questions): count it from 1 again.
  const numbers = entries.filter((entry) => entry.number != null).map((entry) => entry.number);
  const lastQuestion = Math.max(0, ...blocks.map((block) => block.number || 0));
  const shift = !unnumbered && numbers.length && Math.min(...numbers) > lastQuestion ? Math.min(...numbers) - 1 : 0;
  let previous = 0;
  for (const entry of entries) {
    if (entry.label) { previous = entry.number - shift - 1; continue; }
    const number = entry.number != null ? entry.number - shift : previous + 1;
    previous = number;
    const block = unnumbered ? blocks[number - 1] : blocks.find((item) => item.number === number);
    if (!block) continue;
    const afterLetter = samePrompt(entry.text.replace(KEY_LETTER, '').replace(/^[\s.):\-–]+/, ''));
    const byText = block.choices.find((choice) => {
      const words = samePrompt(choice.text);
      return words === samePrompt(entry.text) || (afterLetter && words === afterLetter);
    });
    const letter = byText?.letter || entry.letter;
    if (!letter) continue;
    block.keyAnswer = letter;
    if (!block.answer) block.answer = letter;
  }
}

// The pasted text in blocks: { prompt, choices, answer, number, start, end },
// where start and end are the block's first and last line in the text. An
// answer key at the end isn't a block: it fills in the questions' answers.
function readBlocks(text) {
  const blocks = [];
  const keyEntries = [];
  let inKey = false;
  let current = null;
  text.replace(/\r\n?/g, '\n').split('\n').forEach((raw, index) => {
    const line = raw.replace(/ /g, ' ').replace(/\t/g, ' ').trim();
    if (!line) return;
    const heading = blocks.length ? KEY_HEADING.exec(line) : null;
    // "Answer Key", "Answer Key (Pre-test)" or "Answers: 1. B 2. A", not a sentence that starts with "Answers".
    if (heading && (!heading[1] || readKeyLine(heading[1]) || (heading[1].length <= 30 && !heading[1].includes('?')))) {
      inKey = true;
      current = null;
      keyEntries.push(...(readKeyLine(heading[1]) || []));
      return;
    }
    // Without a heading, the key starts at the first "1. B" after the questions.
    if (inKey || (blocks.some((block) => block.choices.length) && KEY_START.test(line) && !line.endsWith('?'))) {
      const entries = readKeyLine(line);
      if (entries) { inKey = true; current = null; keyEntries.push(...entries); return; }
      inKey = false; // something else after the key: read it as questions again
    }
    const answer = ANSWER_RE.exec(line);
    if (answer && current) { current.answer = answer[1].toLowerCase(); current.end = index; return; }
    const choice = readChoice(line);
    if (choice && current && !current.answer) { current.choices.push(choice); current.end = index; return; }
    if (choice) { current = { prompt: '', choices: [choice], answer: null, number: null, start: index, end: index }; blocks.push(current); return; }
    const numbered = NUM_RE.exec(line);
    if (!current || current.choices.length || current.answer || numbered) {
      current = { prompt: numbered ? numbered[2].trim() : line, choices: [], answer: null, number: numbered ? Number(numbered[1]) : null, start: index, end: index };
      blocks.push(current);
      return;
    }
    current.prompt += ` ${line}`;
    current.end = index;
  });
  applyKey(blocks, keyEntries);
  return blocks;
}

function problemWith(block) {
  const { prompt, choices } = block;
  if (!prompt) return { problem: 'No question text. Write the question on the line above its choices.' };
  if (!choices.length) return { problem: 'No choices found. Start each choice with a., b., c. or d.' };
  if (choices.length === 1) return { problem: 'Only 1 choice. Add at least one more.' };
  if (choices.length > 4) return { problem: `Has ${choices.length} choices. Keep it to 4 or fewer.` };
  const empty = choices.find((choice) => !choice.text);
  if (empty) return { problem: `Choice ${empty.letter} is empty.` };
  if (prompt.length > MAX_PROMPT) return { problem: `The question is longer than ${MAX_PROMPT.toLocaleString()} characters.` };
  const long = choices.find((choice) => choice.text.length > MAX_CHOICE);
  if (long) return { problem: `Choice ${long.letter} is longer than ${MAX_CHOICE} characters.` };

  const marked = choices.map((choice, index) => (choice.marked ? index : -1)).filter((index) => index >= 0);
  if (block.answer) {
    const index = choices.findIndex((choice) => choice.letter === block.answer);
    if (index < 0) return { problem: `The answer says ${block.answer}, but there's no choice ${block.answer}.` };
    if (marked.length && !marked.includes(index)) return { problem: 'The * and the Answer line point to different choices. Keep one.' };
    return { correct: index };
  }
  if (marked.length > 1) return { problem: 'More than one choice has a *. Mark only the correct one.' };
  if (marked.length === 1) return { correct: marked[0] };
  return { problem: 'No correct answer. Put * before the right choice, or add a line like Answer: b.' };
}

// Each question: { prompt, options, correctOption, problem, start, end }.
// problem is null when the question is ready to add. existingPrompts are the
// questions already saved, so pasting the same quiz twice doesn't double them.
export function readPastedQuestions(text, existingPrompts = []) {
  const existing = new Set(existingPrompts.map(samePrompt));
  const seen = new Set();
  return readBlocks(text).map((block) => {
    let { problem, correct } = problemWith(block);
    const key = samePrompt(block.prompt);
    let repeat = false;
    if (!problem && existing.has(key)) { problem = 'This question is already saved.'; repeat = true; }
    else if (!problem && seen.has(key)) { problem = 'This question is in the box twice.'; repeat = true; }
    if (!problem) seen.add(key);
    return {
      prompt: block.prompt,
      options: block.choices.map((choice) => choice.text),
      correctOption: problem ? -1 : correct,
      problem: problem || null,
      repeat, // a copy of a question that's saved or already in the box, not a mistake to fix
      keyAnswer: block.keyAnswer || null, // its answer from the answer key, if the key gave one
      start: block.start,
      end: block.end,
    };
  });
}

// The text of the questions that weren't added, so they stay in the box. A
// question whose answer came from the answer key keeps it as an Answer line,
// since the key itself isn't left in the box.
export function leftoverText(text, questions) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return questions.map((question) => {
    const own = lines.slice(question.start, question.end + 1).join('\n');
    const hasAnswerLine = lines.slice(question.start, question.end + 1).some((line) => ANSWER_RE.test(line.trim()));
    return question.keyAnswer && !hasAnswerLine ? `${own}\nAnswer: ${question.keyAnswer}` : own;
  }).join('\n\n');
}

// Where a question sits in the text: [first character, last character].
export function rangeOf(text, question) {
  const lines = text.split('\n');
  let start = 0;
  for (let index = 0; index < question.start; index += 1) start += lines[index].length + 1;
  let end = start;
  for (let index = question.start; index <= question.end; index += 1) end += lines[index].length + 1;
  return [start, Math.max(start, end - 1)];
}
