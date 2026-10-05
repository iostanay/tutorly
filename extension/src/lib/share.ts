/**
 * Explicit lesson sharing. Builds ONLY from: video link + exact available timestamp, the
 * short explanation in the learning language, and one practice question. Never includes
 * notes, submitted answers, revision history, identity or learning history.
 */
import { buildWatchUrl } from './messages';
import type { QuizQuestion } from './api';

export interface LessonCard {
  videoTitle: string | null;
  videoId: string | null;
  timestampMs: number | null;
  passage: string;
  explanation: string;
  example: string;
  language: string;
  question: QuizQuestion | null;
}

export function lessonLink(card: LessonCard): string | null {
  if (!card.videoId) return null;
  return buildWatchUrl(card.videoId, card.timestampMs ?? 0);
}

export function formatTs(ms: number | null): string {
  if (ms === null) return '';
  const t = Math.floor(ms / 1000);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return `${h ? h + ':' : ''}${h ? String(m).padStart(2, '0') : m}:${String(s).padStart(2, '0')}`;
}

/** Plain text for clipboard. Deterministic; contains nothing beyond the LessonCard fields. */
export function lessonText(card: LessonCard): string {
  const lines: string[] = [];
  lines.push(card.videoTitle ? `📺 ${card.videoTitle}` : '📺 YouTube lesson');
  const link = lessonLink(card);
  if (link) lines.push(`${card.timestampMs !== null ? `⏱ ${formatTs(card.timestampMs)} · ` : ''}${link}`);
  lines.push('');
  lines.push(`“${card.passage.trim()}”`);
  lines.push('');
  lines.push(card.explanation.trim());
  if (card.example.trim()) {
    lines.push('');
    lines.push(`Example: ${card.example.trim()}`);
  }
  if (card.question) {
    lines.push('');
    lines.push(`❓ ${card.question.question}`);
    card.question.choices.forEach((c, i) => lines.push(`  ${String.fromCharCode(65 + i)}. ${c}`));
    lines.push(`Answer: ${String.fromCharCode(65 + card.question.correctIndex)}`);
  }
  lines.push('');
  lines.push('Made with Tutorly');
  return lines.join('\n');
}

/** Render the card to a PNG data URL with the Canvas API (no extra dependencies). */
export function renderLessonImage(card: LessonCard, fontFamily: string, dir: 'ltr' | 'rtl'): string | null {
  if (typeof document === 'undefined') return null;
  const W = 1080;
  const pad = 64;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const wrap = (text: string, font: string, maxW: number): string[] => {
    ctx.font = font;
    const out: string[] = [];
    for (const para of text.split('\n')) {
      const words = para.split(/(\s+)/);
      let line = '';
      for (const w of words) {
        const trial = line + w;
        if (ctx.measureText(trial).width > maxW && line) {
          out.push(line.trimEnd());
          line = w.trimStart();
        } else line = trial;
      }
      out.push(line.trimEnd());
    }
    return out;
  };
  const blocks: Array<{ text: string; font: string; color: string; gap: number }> = [];
  const title = card.videoTitle ?? 'YouTube lesson';
  blocks.push({ text: title, font: `600 34px ${fontFamily}`, color: '#1e1b4b', gap: 8 });
  const link = lessonLink(card);
  if (link) blocks.push({ text: `${card.timestampMs !== null ? formatTs(card.timestampMs) + ' · ' : ''}${link}`, font: `400 22px ${fontFamily}`, color: '#4f46e5', gap: 24 });
  blocks.push({ text: `“${card.passage.trim()}”`, font: `italic 400 26px ${fontFamily}`, color: '#334155', gap: 24 });
  blocks.push({ text: card.explanation.trim(), font: `400 30px ${fontFamily}`, color: '#0f172a', gap: 16 });
  if (card.example.trim()) blocks.push({ text: `Example: ${card.example.trim()}`, font: `400 26px ui-monospace, Menlo, ${fontFamily}`, color: '#0f766e', gap: 24 });
  if (card.question) {
    blocks.push({ text: card.question.question, font: `600 28px ${fontFamily}`, color: '#1e1b4b', gap: 8 });
    card.question.choices.forEach((c, i) => blocks.push({ text: `${String.fromCharCode(65 + i)}. ${c}`, font: `400 26px ${fontFamily}`, color: '#334155', gap: 4 }));
    blocks.push({ text: `Answer: ${String.fromCharCode(65 + card.question.correctIndex)}`, font: `400 22px ${fontFamily}`, color: '#64748b', gap: 24 });
  }
  blocks.push({ text: 'Made with Tutorly', font: `400 20px ${fontFamily}`, color: '#94a3b8', gap: 0 });
  const lines = blocks.map((b) => ({ ...b, lines: wrap(b.text, b.font, W - pad * 2), lh: Number.parseInt(b.font.match(/(\d+)px/)?.[1] ?? '24', 10) * 1.45 }));
  const H = pad * 2 + lines.reduce((h, b) => h + b.lines.length * b.lh + b.gap, 0);
  canvas.width = W;
  canvas.height = Math.ceil(H);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.fillStyle = '#4f46e5';
  ctx.fillRect(0, 0, W, 10);
  ctx.direction = dir;
  ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
  const x = dir === 'rtl' ? W - pad : pad;
  let y = pad;
  for (const b of lines) {
    ctx.font = b.font;
    ctx.fillStyle = b.color;
    for (const l of b.lines) {
      y += b.lh;
      ctx.fillText(l, x, y);
    }
    y += b.gap;
  }
  return canvas.toDataURL('image/png');
}
