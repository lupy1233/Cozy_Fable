import { production } from '@marketplace/pricing';

// Intrebarile firmei: un singur loc de unde ecranul ia registrul (packages/pricing/src/production/questions.ts).
export const {
  agreeAll, agreeChapter, answerBody, applyAnswers, askedQuestions, changedFields, choicesNow, clipAdvice, conditionPaths, currentValue, decidingNow, fieldsNow, FIRST_QUESTIONS, firmRules, fromShown, HINGE_COUNTS, isAsked, isGiven, isOldValue, laterBody, lostRunner, MACHINE_LIMIT_KEYS, MOVED_RULE_QUESTIONS, olderRule, outgrown, outputsNow, proposedValue,
  QUESTION_CHAPTERS, questionById, questionOf, questionOrder, questionProblems, questionProgress, QUESTIONS, questionState, readWith, sameAnswer, shelfRowAdvice, shownValue, sideAdvice, startValue, toShown, usedNow, withoutRails,
} = production;
export type AgreeAnswer = production.AgreeAnswer;
export type AnswerProblem = production.AnswerProblem;
export type AnswersBody = production.AnswersBody;
export type FirmRules = production.FirmRules;
export type Question = production.Question;
export type QuestionChapter = production.QuestionChapter;
export type QuestionField = production.QuestionField;
export type QuestionSample = production.QuestionSample;
export type QuestionState = production.QuestionState;
export type ReadAnswer = production.ReadAnswer;
export type RuleKey = production.RuleKey;
/** ce e scris pe ecran si inca nesalvat, pe reguli */
export type Draft = Partial<Record<RuleKey, unknown>>;
