/**
 * Backend client. All paid providers are called by the backend; the extension only talks
 * to BACKEND_ORIGIN. Every call takes an AbortSignal so stale requests can be cancelled.
 */
import { z } from 'zod';
import type { Cue, Provenance, Scope } from './captions/types';

export const BACKEND_ORIGIN = __BACKEND_ORIGIN__;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
  get isAuth() {
    return this.status === 401;
  }
  get isQuota() {
    return this.status === 429 && this.code === 'quota_exceeded';
  }
}

export interface PassageCue {
  id: string;
  startMs: number | null;
  endMs: number | null;
  text: string;
}

export interface TranslateRequest {
  cues: PassageCue[];
  targetLanguage: string;
  sourceLanguage?: string | null;
  requestId: string;
}
export const translateResponseSchema = z.object({
  provider: z.string(),
  model: z.string().nullable(),
  sourceLanguage: z.string().nullable(),
  targetLanguage: z.string(),
  cues: z.array(z.object({ id: z.string(), text: z.string(), cached: z.boolean() })),
  usage: z.object({ charactersCharged: z.number(), remaining: z.record(z.string(), z.number()).optional() }).optional(),
});
export type TranslateResponse = z.infer<typeof translateResponseSchema>;

export type ExplainMode = 'simple' | 'detailed';

export interface ExplainRequest {
  passage: PassageCue[];
  mode?: ExplainMode;
  contextBefore: PassageCue[];
  contextAfter: PassageCue[];
  targetLanguage: string;
  sourceLanguage?: string | null;
  videoTitle?: string | null;
  provenance: Provenance;
  scope: Scope;
  requestId: string;
}
export const explainResponseSchema = z.object({
  provider: z.string(),
  model: z.string().nullable(),
  targetLanguage: z.string(),
  mode: z.enum(['simple', 'detailed']).default('simple'),
  translation: z.string(),
  explanation: z.string(),
  example: z.string().default(''),
  extraExamples: z.array(z.string()).default([]),
  assumptions: z.array(z.string()).default([]),
  keyTerms: z.array(z.object({ term: z.string(), meaning: z.string() })),
  contextSufficient: z.boolean(),
  caveat: z.string().nullable(),
  usage: z.object({ requestsCharged: z.number(), remaining: z.record(z.string(), z.number()).optional() }).optional(),
});
export type ExplainResponse = z.infer<typeof explainResponseSchema>;

export const quizQuestionSchema = z.object({
  question: z.string().min(1),
  choices: z.array(z.string().min(1)).length(4),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(1),
});
export type QuizQuestion = z.infer<typeof quizQuestionSchema>;
export const quizResponseSchema = z.object({
  provider: z.string(),
  model: z.string().nullable(),
  targetLanguage: z.string(),
  questions: z.array(quizQuestionSchema).length(5),
  coverage: z.string(),
  usage: z.object({ requestsCharged: z.number(), remaining: z.record(z.string(), z.number()).optional() }).optional(),
});
export type QuizResponse = z.infer<typeof quizResponseSchema>;
export interface QuizRequest {
  passage: PassageCue[];
  targetLanguage: string;
  sourceLanguage?: string | null;
  videoTitle?: string | null;
  scope: Scope;
  requestId: string;
}

export const practiceResponseSchema = z.object({
  provider: z.string(),
  model: z.string().nullable(),
  targetLanguage: z.string(),
  question: quizQuestionSchema,
  coverage: z.string(),
  usage: z.object({ requestsCharged: z.number(), remaining: z.record(z.string(), z.number()).optional() }).optional(),
});
export type PracticeResponse = z.infer<typeof practiceResponseSchema>;
export interface PracticeRequest {
  passage: PassageCue[];
  targetLanguage: string;
  sourceLanguage?: string | null;
  videoTitle?: string | null;
  scope: Scope;
  requestId: string;
}

export const revisionCardSchema = z.object({
  id: z.string(),
  videoId: z.string().nullable(),
  videoUrl: z.string().nullable(),
  videoTitle: z.string().nullable(),
  timestampMs: z.number().nullable(),
  passage: z.string(),
  question: quizQuestionSchema,
  chosenIndex: z.number().int(),
  feedback: z.string(),
  language: z.string(),
  clientId: z.string().nullable(),
  status: z.enum(['due', 'mastered']),
  attempts: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RemoteRevisionCard = z.infer<typeof revisionCardSchema>;

export const languageRegistrySchema = z.object({
  defaultLearningLanguage: z.string(),
  uiLocales: z.array(z.string()),
  languages: z.array(
    z.object({
      code: z.string(),
      direction: z.enum(['ltr', 'rtl']),
      capabilities: z.object({ translate: z.boolean(), explain: z.boolean(), practice: z.boolean(), ui: z.boolean(), verifiedLive: z.boolean() }),
    }),
  ),
  verification: z.string(),
});

const priceSchema = z.object({ amountMinor: z.number(), currency: z.string(), interval: z.string() }).nullable();
export const creditPackSchema = z.object({
  id: z.string(),
  name: z.string(),
  credits: z.number(),
  price: z.object({ amountMinor: z.number(), currency: z.string() }),
  perCreditMinor: z.number(),
});
export type CreditPack = z.infer<typeof creditPackSchema>;

export const creditsInfoSchema = z.object({
  enabled: z.boolean(),
  balance: z.number(),
  trialCredits: z.number(),
  trialGranted: z.boolean(),
  costs: z.record(z.string(), z.number()),
});
export type CreditsInfo = z.infer<typeof creditsInfoSchema>;

export const plansSchema = z.object({
  model: z.enum(['credits', 'subscription']).default('subscription'),
  currency: z.string(),
  checkoutEnabled: z.boolean(),
  provider: z.string(),
  trial: z.object({ credits: z.number(), oneTime: z.boolean() }).optional(),
  creditCosts: z.record(z.string(), z.number()).optional(),
  packs: z.array(creditPackSchema).default([]),
  plans: z.array(
    z.object({
      id: z.enum(['free', 'monthly', 'yearly']),
      name: z.string(),
      price: priceSchema,
      discountPercentVsMonthly: z.number().nullable().optional(),
      quota: z.record(z.string(), z.number()),
      ads: z.boolean(),
      features: z.array(z.string()),
      renewal: z.string().optional(),
    }),
  ),
  sponsorSlot: z.object({ enabled: z.boolean(), label: z.string(), title: z.string().nullable(), body: z.string().nullable(), url: z.string().nullable() }),
  notes: z.string(),
});
export type Plans = z.infer<typeof plansSchema>;

export const billingStatusSchema = z.object({
  tier: z.string(),
  model: z.enum(['credits', 'subscription']).default('subscription'),
  credits: creditsInfoSchema.nullable().optional(),
  plan: z.string().nullable(),
  renewsAt: z.string().nullable(),
  cancelled: z.boolean(),
  subscriptionId: z.string().nullable(),
  checkoutEnabled: z.boolean(),
  provider: z.string(),
  adsEnabled: z.boolean(),
  sponsorSlot: z.object({ enabled: z.boolean(), label: z.string().optional(), title: z.string().nullable().optional(), body: z.string().nullable().optional(), url: z.string().nullable().optional() }),
});
export type BillingStatus = z.infer<typeof billingStatusSchema>;

export const noteSchema = z.object({
  id: z.string(),
  videoId: z.string().nullable(),
  videoUrl: z.string().nullable(),
  videoTitle: z.string().nullable(),
  timestampMs: z.number().nullable(),
  originalText: z.string(),
  translatedText: z.string().nullable(),
  explanation: z.string().nullable(),
  language: z.string(),
  clientId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RemoteNote = z.infer<typeof noteSchema>;

export const usageSchema = z.object({
  tier: z.string(),
  subject: z.string(),
  period: z.string(),
  limits: z.record(z.string(), z.number()),
  used: z.record(z.string(), z.number()),
  remaining: z.record(z.string(), z.number()),
  credits: creditsInfoSchema.nullable().optional(),
});
export type Usage = z.infer<typeof usageSchema>;

export const healthSchema = z.object({
  status: z.literal('ok'),
  version: z.string(),
  providerMode: z.enum(['live', 'fixture']),
  features: z.object({ translation: z.boolean(), explanation: z.boolean(), auth: z.boolean(), database: z.boolean() }),
});
export type Health = z.infer<typeof healthSchema>;

export interface ClientOptions {
  getAuthHeader: () => Promise<string | null>;
  /** Called once on a 401; return true to retry with a fresh header (e.g. after discarding a stale guest token). */
  onUnauthorized?: () => Promise<boolean>;
}

async function request<T>(
  opts: ClientOptions,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body: unknown,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
  timeoutMs = 45_000,
  _retried = false,
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), timeoutMs);
  const onAbort = () => ctrl.abort(signal?.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const auth = await opts.getAuthHeader();
    if (auth) headers.Authorization = auth;
    let res: Response;
    try {
      res = await fetch(`${BACKEND_ORIGIN}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch (e) {
      if (ctrl.signal.aborted && (ctrl.signal.reason as { name?: string } | undefined)?.name === 'TimeoutError') {
        throw new ApiError(0, 'timeout', 'The server took too long to respond. Please try again.');
      }
      if (ctrl.signal.aborted) throw e;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new ApiError(0, 'offline', 'You appear to be offline.');
      }
      throw new ApiError(0, 'network', `Could not reach the Tutorly server at ${BACKEND_ORIGIN}.`);
    }
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON body */
    }
    if (res.status === 401 && !_retried && opts.onUnauthorized && (await opts.onUnauthorized())) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      return request(opts, method, path, body, schema, signal, timeoutMs, true);
    }
    if (!res.ok) {
      const err = (json as { error?: { code?: string; message?: string } } | null)?.error;
      const retry = Number(res.headers.get('Retry-After')) || undefined;
      throw new ApiError(res.status, err?.code ?? `http_${res.status}`, err?.message ?? `Request failed (${res.status})`, retry);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new ApiError(res.status, 'bad_response', 'The server returned an unexpected response.');
    return parsed.data;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function createApi(opts: ClientOptions) {
  return {
    health: (signal?: AbortSignal) => request(opts, 'GET', '/healthz', undefined, healthSchema, signal, 8000),
    translate: (body: TranslateRequest, signal?: AbortSignal) => request(opts, 'POST', '/v1/translate', body, translateResponseSchema, signal),
    explain: (body: ExplainRequest, signal?: AbortSignal) => request(opts, 'POST', '/v1/explain', body, explainResponseSchema, signal, 60_000),
    quiz: (body: QuizRequest, signal?: AbortSignal) => request(opts, 'POST', '/v1/quiz', body, quizResponseSchema, signal, 60_000),
    usage: (signal?: AbortSignal) => request(opts, 'GET', '/v1/usage', undefined, usageSchema, signal),
    practice: (body: PracticeRequest, signal?: AbortSignal) => request(opts, 'POST', '/v1/practice', body, practiceResponseSchema, signal, 60_000),
    languages: (signal?: AbortSignal) => request(opts, 'GET', '/v1/languages', undefined, languageRegistrySchema, signal, 8000),
    plans: (signal?: AbortSignal) => request(opts, 'GET', '/v1/plans', undefined, plansSchema, signal, 8000),
    billing: {
      status: (signal?: AbortSignal) => request(opts, 'GET', '/v1/billing/status', undefined, billingStatusSchema, signal),
      checkout: (plan: 'monthly' | 'yearly', signal?: AbortSignal) => request(opts, 'POST', '/v1/billing/checkout', { plan }, z.object({ url: z.string(), subscriptionId: z.string(), note: z.string() }), signal),
      buyCredits: (pack: string, signal?: AbortSignal) => request(opts, 'POST', '/v1/billing/checkout', { pack }, z.object({ url: z.string(), paymentLinkId: z.string(), note: z.string() }), signal),
      cancel: (signal?: AbortSignal) => request(opts, 'POST', '/v1/billing/cancel', { atCycleEnd: true }, z.object({ requested: z.boolean(), atCycleEnd: z.boolean() }), signal),
    },
    revision: {
      list: (signal?: AbortSignal) => request(opts, 'GET', '/v1/revision', undefined, z.object({ cards: z.array(revisionCardSchema) }), signal),
      create: (c: Omit<RemoteRevisionCard, 'id' | 'status' | 'attempts' | 'createdAt' | 'updatedAt'>, signal?: AbortSignal) => request(opts, 'POST', '/v1/revision', c, revisionCardSchema, signal),
      update: (id: string, patch: { status?: 'due' | 'mastered'; attempts?: number }, signal?: AbortSignal) => request(opts, 'PATCH', `/v1/revision/${encodeURIComponent(id)}`, patch, revisionCardSchema, signal),
      remove: (id: string, signal?: AbortSignal) => request(opts, 'DELETE', `/v1/revision/${encodeURIComponent(id)}`, undefined, z.object({ deleted: z.boolean() }), signal),
    },
    guestToken: (signal?: AbortSignal) => request(opts, 'POST', '/v1/auth/guest', {}, z.object({ token: z.string(), expiresAt: z.number() }), signal),
    notes: {
      list: (q: string | undefined, signal?: AbortSignal) =>
        request(opts, 'GET', `/v1/notes${q ? `?q=${encodeURIComponent(q)}` : ''}`, undefined, z.object({ notes: z.array(noteSchema) }), signal),
      create: (n: Omit<RemoteNote, 'id' | 'createdAt' | 'updatedAt'>, signal?: AbortSignal) =>
        request(opts, 'POST', '/v1/notes', n, noteSchema, signal),
      update: (id: string, patch: Partial<Pick<RemoteNote, 'originalText' | 'translatedText' | 'explanation' | 'timestampMs'>>, signal?: AbortSignal) =>
        request(opts, 'PATCH', `/v1/notes/${encodeURIComponent(id)}`, patch, noteSchema, signal),
      remove: (id: string, signal?: AbortSignal) =>
        request(opts, 'DELETE', `/v1/notes/${encodeURIComponent(id)}`, undefined, z.object({ deleted: z.boolean() }), signal),
      migrate: (notes: Array<Omit<RemoteNote, 'id' | 'createdAt' | 'updatedAt'> & { clientId: string }>, signal?: AbortSignal) =>
        request(opts, 'POST', '/v1/notes/migrate', { notes }, z.object({ created: z.number(), skipped: z.number(), mapping: z.record(z.string(), z.string()) }), signal),
      export: (format: 'markdown' | 'json', signal?: AbortSignal) =>
        request(opts, 'GET', `/v1/notes/export?format=${format}`, undefined, z.object({ format: z.string(), content: z.string() }), signal),
    },
    quizAttempts: {
      create: (a: { videoId: string | null; language: string; score: number; total: number; answers: number[]; questions: QuizQuestion[] }, signal?: AbortSignal) =>
        request(opts, 'POST', '/v1/quiz/attempts', a, z.object({ id: z.string() }), signal),
      list: (signal?: AbortSignal) =>
        request(opts, 'GET', '/v1/quiz/attempts', undefined, z.object({ attempts: z.array(z.object({ id: z.string(), videoId: z.string().nullable(), language: z.string(), score: z.number(), total: z.number(), createdAt: z.string() })) }), signal),
    },
    account: {
      deleteAll: (signal?: AbortSignal) => request(opts, 'DELETE', '/v1/account', undefined, z.object({ deleted: z.boolean() }), signal),
    },
  };
}
export type Api = ReturnType<typeof createApi>;

/** Convert cues to the compact wire format. */
export function toPassage(cues: Cue[]): PassageCue[] {
  return cues.map((c) => ({ id: c.id, startMs: c.startMs, endMs: c.endMs, text: c.text }));
}
