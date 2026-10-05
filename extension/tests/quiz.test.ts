import { describe, expect, it } from 'vitest';
import { quizResponseSchema } from '@/lib/api';
import { scoreQuiz } from '@/lib/quiz';

const q = (i: number) => ({ question: `Q${i}?`, choices: ['a', 'b', 'c', 'd'], correctIndex: i % 4, explanation: 'because' });

describe('quiz client validation', () => {
  it('accepts exactly five well-formed questions', () => {
    const ok = quizResponseSchema.safeParse({ provider: 'gemini', model: 'm', targetLanguage: 'bn', questions: [0, 1, 2, 3, 4].map(q), coverage: 'x' });
    expect(ok.success).toBe(true);
  });
  it('rejects malformed quizzes before display', () => {
    expect(quizResponseSchema.safeParse({ provider: 'g', model: null, targetLanguage: 'bn', questions: [0, 1, 2, 3].map(q), coverage: 'x' }).success).toBe(false);
    const bad = { ...q(0), choices: ['a', 'b', 'c'] };
    expect(quizResponseSchema.safeParse({ provider: 'g', model: null, targetLanguage: 'bn', questions: [bad, q(1), q(2), q(3), q(4)], coverage: 'x' }).success).toBe(false);
    const badIdx = { ...q(0), correctIndex: 4 };
    expect(quizResponseSchema.safeParse({ provider: 'g', model: null, targetLanguage: 'bn', questions: [badIdx, q(1), q(2), q(3), q(4)], coverage: 'x' }).success).toBe(false);
  });
  it('scores correctly', () => {
    const qs = [0, 1, 2, 3, 4].map(q);
    expect(scoreQuiz(qs, [0, 1, 2, 3, 0])).toBe(5);
    expect(scoreQuiz(qs, [0, 0, 0, 0, 0])).toBe(2);
    expect(scoreQuiz(qs, [null, null, null, null, null])).toBe(0);
  });
});
