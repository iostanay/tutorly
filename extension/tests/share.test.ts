import { describe, expect, it } from 'vitest';
import { type LessonCard, formatTs, lessonLink, lessonText } from '@/lib/share';

const card: LessonCard = {
  videoTitle: 'Learn Python',
  videoId: 'rfscVS0vtbw',
  timestampMs: 843_000,
  passage: 'A for loop repeats a block of code.',
  explanation: 'একটি for লুপ কোডের একটি ব্লক বারবার চালায়।',
  example: '`for i in range(3): print(i)`',
  language: 'bn',
  question: { question: 'What does a for loop do?', choices: ['Repeats code', 'Deletes files', 'Draws', 'Sleeps'], correctIndex: 0, explanation: 'private feedback text' },
};

describe('lesson sharing', () => {
  it('builds a timestamped youtube link only from a validated id', () => {
    expect(lessonLink(card)).toBe('https://www.youtube.com/watch?v=rfscVS0vtbw&t=843s');
    expect(lessonLink({ ...card, videoId: null })).toBeNull();
    expect(formatTs(843_000)).toBe('14:03');
    expect(formatTs(null)).toBe('');
  });
  it('contains exactly the public lesson fields and nothing private', () => {
    const text = lessonText(card);
    expect(text).toContain('Learn Python');
    expect(text).toContain('⏱ 14:03 · https://www.youtube.com/watch?v=rfscVS0vtbw&t=843s');
    expect(text).toContain('A for loop repeats');
    expect(text).toContain('একটি for লুপ');
    expect(text).toContain('Example: `for i in range(3): print(i)`');
    expect(text).toContain('A. Repeats code');
    expect(text).toContain('Answer: A');
    // The learner's own answer / feedback history is never part of the card
    expect(text).not.toContain('private feedback text');
    expect(text).not.toMatch(/email|user|attempt|history|note/i);
  });
  it('omits the timestamp line for untimed pasted text and the question when absent', () => {
    const t = lessonText({ ...card, videoId: null, timestampMs: null, question: null });
    expect(t).not.toContain('youtube.com');
    expect(t).not.toContain('⏱');
    expect(t).not.toContain('Answer:');
  });
});
