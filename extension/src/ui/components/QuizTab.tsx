import { useCallback, useEffect, useRef, useState } from 'react';
import { type QuizQuestion, type QuizResponse, toPassage } from '@/lib/api';
import type { Cue, Scope } from '@/lib/captions/types';
import { type LocalQuizAttempt, getItem, setItem, uuid } from '@/lib/storage';
import { useApp } from '../AppContext';
import { describeError } from './LearnTab';
import { Banner, Button, Empty, LangText, Section } from './primitives';

export interface QuizRequestInput {
  cues: Cue[];
  videoId: string | null;
  videoTitle: string | null;
  sourceLanguage: string | null;
  scope: Scope;
  epoch: number;
}

export function scoreQuiz(questions: QuizQuestion[], answers: Array<number | null>): number {
  return questions.reduce((n, q, i) => n + (answers[i] === q.correctIndex ? 1 : 0), 0);
}

export function QuizTab({ request }: { request: QuizRequestInput | null }) {
  const { api, prefs, strings, user } = useApp();
  const s = strings.quiz;
  const [quiz, setQuiz] = useState<QuizResponse | null>(null);
  const [answers, setAnswers] = useState<Array<number | null>>([]);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<LocalQuizAttempt[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const lastRequestRef = useRef<QuizRequestInput | null>(null);

  useEffect(() => {
    getItem('quizAttempts').then(setAttempts);
  }, []);

  const generate = useCallback(
    async (req: QuizRequestInput) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setBusy(true);
      setError(null);
      setQuiz(null);
      setSubmitted(false);
      try {
        const r = await api.quiz(
          { passage: toPassage(req.cues), targetLanguage: prefs.contentLanguage, sourceLanguage: req.sourceLanguage, videoTitle: req.videoTitle, scope: req.scope, requestId: uuid() },
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;
        setQuiz(r);
        setAnswers(new Array(r.questions.length).fill(null));
      } catch (e) {
        if (!ctrl.signal.aborted) setError(describeError(e, strings));
      } finally {
        if (!ctrl.signal.aborted) setBusy(false);
      }
    },
    [api, prefs.contentLanguage, strings],
  );

  // Generate when a new request arrives from the Learn tab.
  useEffect(() => {
    if (request && request !== lastRequestRef.current) {
      lastRequestRef.current = request;
      generate(request);
    }
  }, [generate, request]);

  // Drop the quiz if the video changed underneath us.
  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const submit = async () => {
    if (!quiz) return;
    setSubmitted(true);
    const score = scoreQuiz(quiz.questions, answers);
    const attempt: LocalQuizAttempt = {
      id: uuid(),
      videoId: request?.videoId ?? null,
      language: quiz.targetLanguage,
      score,
      total: quiz.questions.length,
      createdAt: new Date().toISOString(),
      answers: answers.map((a) => a ?? -1),
      questions: quiz.questions,
    };
    const next = [attempt, ...attempts].slice(0, 100);
    setAttempts(next);
    await setItem('quizAttempts', next);
    if (user) {
      api.quizAttempts.create({ videoId: attempt.videoId, language: attempt.language, score, total: attempt.total, answers: attempt.answers, questions: quiz.questions }).catch((e) => setError(describeError(e, strings)));
    }
  };

  const retry = () => {
    setAnswers(new Array(quiz?.questions.length ?? 0).fill(null));
    setSubmitted(false);
  };

  const score = quiz && submitted ? scoreQuiz(quiz.questions, answers) : null;

  return (
    <div className="flex flex-col gap-3">
      <Section title={strings.tabs.quiz}>
        {!quiz && !busy && !error && <Empty>{s.empty}</Empty>}
        {busy && <Banner tone="info">{strings.status.loading}</Banner>}
        {error && (
          <Banner tone="error" action={request && <Button onClick={() => generate(request)}>Retry</Button>}>
            {error}
          </Banner>
        )}
        {quiz && (
          <>
            <Banner tone="warn">
              {s.scope} {quiz.coverage}
              {quiz.provider === 'fixture' && ' — FIXTURE (development demo)'}
            </Banner>
            <ol className="mt-2 flex flex-col gap-3">
              {quiz.questions.map((q, qi) => {
                const chosen = answers[qi];
                return (
                  <li key={qi}>
                    <fieldset>
                      <legend className="mb-1 text-sm font-medium">
                        <LangText code={quiz.targetLanguage} as="span">
                          {qi + 1}. {q.question}
                        </LangText>
                      </legend>
                      <div className="flex flex-col gap-1">
                        {q.choices.map((c, ci) => {
                          const correct = submitted && ci === q.correctIndex;
                          const wrong = submitted && chosen === ci && ci !== q.correctIndex;
                          return (
                            <label
                              key={ci}
                              className={`flex cursor-pointer items-start gap-2 rounded-md border px-2 py-1 text-sm ${
                                correct ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950' : wrong ? 'border-red-400 bg-red-50 dark:bg-red-950' : 'border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <input
                                type="radio"
                                name={`q${qi}`}
                                checked={chosen === ci}
                                disabled={submitted}
                                onChange={() => setAnswers((a) => a.map((v, i) => (i === qi ? ci : v)))}
                                className="focus-ring mt-1"
                              />
                              <LangText code={quiz.targetLanguage} as="span">
                                {c}
                              </LangText>
                            </label>
                          );
                        })}
                      </div>
                      {submitted && (
                        <LangText code={quiz.targetLanguage} className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                          {q.explanation}
                        </LangText>
                      )}
                    </fieldset>
                  </li>
                );
              })}
            </ol>
            <div className="mt-3 flex items-center gap-2">
              {!submitted ? (
                <Button variant="primary" onClick={submit} disabled={answers.some((a) => a === null)}>
                  {s.submit}
                </Button>
              ) : (
                <>
                  <span className="text-sm font-semibold" role="status">
                    {s.score(score ?? 0, quiz.questions.length)}
                  </span>
                  <Button onClick={retry}>{s.retry}</Button>
                  {request && <Button variant="ghost" onClick={() => generate(request)}>New questions</Button>}
                </>
              )}
            </div>
          </>
        )}
      </Section>
      {attempts.length > 0 && (
        <Section title="Past attempts (this device)">
          <ul className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-300">
            {attempts.slice(0, 10).map((a) => (
              <li key={a.id} className="flex justify-between">
                <span>
                  {new Date(a.createdAt).toLocaleString()} · {a.language}
                  {a.videoId ? ` · ${a.videoId}` : ''}
                </span>
                <span className="font-mono">
                  {a.score}/{a.total}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
