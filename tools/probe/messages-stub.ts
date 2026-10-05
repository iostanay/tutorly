// Probe-only stub: skips zod validation (validation is covered by unit tests) to keep the bundle small.
export { extractVideoId } from '../../extension/src/lib/messages-core';
export const toContentSchema = null;
export function safeParse(_s: unknown, v: unknown) { return v; }
