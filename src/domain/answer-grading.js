import {decimalValue} from './decimal-answer.js';

export const normalizeAnswerText = value => value.normalize('NFKC').trim();

export function sameAnswerSet(response, expected) {
  if (response.length !== expected.length) return false;
  const unique = new Set(expected);
  return unique.size === expected.length
    && new Set(response).size === response.length
    && response.every(value => unique.has(value));
}

// One grading unit can have several inputs. Count comes from the prompt,
// never from the answer key (e.g. “select all that apply”).
export function canSubmitValues(values, count) {
  if (!Array.isArray(values) || !values.length || !values.every(value => typeof value === 'string')) return false;
  const entered = value => value.trim() !== '';
  return count === undefined ? values.some(entered) : values.length === count && values.every(entered);
}

// Rules operate on decoded values. A non-match can require human judgment.
export function gradeValues({method, answers}, values, {skipped=false}={}) {
  const verdict = match => match ? 'correct' : 'incorrect';
  switch (method) {
    case 'exactChoiceSet':
      return verdict(!skipped && sameAnswerSet(values, answers));
    case 'oneOf':
      return verdict(!skipped && values.length === 1 && answers.includes(values[0]));
    case 'exactDecimal': {
      const number = values.length === 1 ? decimalValue(values[0]) : null;
      if (skipped || number === null) return 'needsReview';
      return verdict(answers.some(answer => decimalValue(answer) === number));
    }
    case 'exactText':
      return !skipped && values.length === 1 && answers.some(answer => normalizeAnswerText(answer) === normalizeAnswerText(values[0]))
        ? 'correct' : 'needsReview';
    case 'unordered': {
      const terms = values.map(normalizeAnswerText).filter(Boolean);
      if (skipped || terms.length !== answers.length || new Set(terms).size !== terms.length) return 'incorrect';
      return sameAnswerSet(terms, answers.map(normalizeAnswerText)) ? 'correct' : 'needsReview';
    }
    case 'self':
      return 'needsReview';
    default:
      throw Error('未対応の採点方式です。');
  }
}

// Assistance describes the learning outcome, not whether a choice matched.
export function practiceOutcome(correct, hintsBeforeAnswer, answerViewedBefore) {
  if (answerViewedBefore) return 'revealed';
  if (!correct) return 'incorrect';
  return hintsBeforeAnswer ? 'assisted' : 'correct';
}
