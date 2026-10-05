/** Zod-free helpers shared by messages.ts (kept separate so lightweight bundles can import them). */
export const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function extractVideoId(url: string): string | null {
  try {
    const u = new URL(url);
    if (!/^(www\.|m\.)?youtube\.com$/.test(u.hostname)) return null;
    if (u.pathname === '/watch') {
      const v = u.searchParams.get('v');
      return v && VIDEO_ID_RE.test(v) ? v : null;
    }
    const m = u.pathname.match(/^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})$/);
    return m ? m[1]! : null;
  } catch {
    return null;
  }
}
