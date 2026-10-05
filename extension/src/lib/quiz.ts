import type { QuizQuestion } from './api';

export function scoreQuiz(questions: QuizQuestion[], answers: Array<number | null>): number {
  return questions.reduce((n, q, i) => n + (answers[i] === q.correctIndex ? 1 : 0), 0);
}
