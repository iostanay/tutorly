/**
 * Supabase Auth for an extension context.
 *
 * - Sessions are persisted in chrome.storage.local via a custom storage adapter (the default
 *   adapter uses window.localStorage, which is per-extension-page and not shared with the
 *   side panel/popup reliably).
 * - Email + password only (per https://supabase.com/docs/guides/auth/passwords). Social
 *   login would need chrome.identity.launchWebAuthFlow and is intentionally not included.
 * - If the build has no Supabase URL/anon key, `createAuth()` returns a "not configured"
 *   auth whose methods explain that cloud sync is unavailable.
 */
import { type Session, type SupabaseClient, createClient } from '@supabase/supabase-js';
import { clearSessionState } from './storage';

export const SUPABASE_URL = __SUPABASE_URL__;
export const SUPABASE_ANON_KEY = __SUPABASE_ANON_KEY__;
export const AUTH_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const chromeStorageAdapter = {
  async getItem(key: string): Promise<string | null> {
    const r = await chrome.storage.local.get(key);
    const v = r[key];
    return typeof v === 'string' ? v : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    await chrome.storage.local.set({ [key]: value });
  },
  async removeItem(key: string): Promise<void> {
    await chrome.storage.local.remove(key);
  },
};

export interface AuthUser {
  id: string;
  email: string | null;
}

export interface Auth {
  configured: boolean;
  client: SupabaseClient | null;
  getSession(): Promise<Session | null>;
  /** Returns a valid access token, refreshing if necessary; null when signed out/expired. */
  getAccessToken(): Promise<string | null>;
  signIn(email: string, password: string): Promise<{ error: string | null }>;
  signUp(email: string, password: string): Promise<{ error: string | null; needsConfirmation: boolean }>;
  signOut(): Promise<void>;
  onChange(cb: (user: AuthUser | null) => void): () => void;
}

let singleton: Auth | null = null;

export function createAuth(): Auth {
  if (singleton) return singleton;
  if (!AUTH_CONFIGURED) {
    singleton = {
      configured: false,
      client: null,
      getSession: async () => null,
      getAccessToken: async () => null,
      signIn: async () => ({ error: 'Cloud sync is not configured in this build.' }),
      signUp: async () => ({ error: 'Cloud sync is not configured in this build.', needsConfirmation: false }),
      signOut: async () => clearSessionState(),
      onChange: () => () => {},
    };
    return singleton;
  }
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      storage: chromeStorageAdapter,
      storageKey: 'tutorly-supabase-auth',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  });
  singleton = {
    configured: true,
    client,
    async getSession() {
      const { data } = await client.auth.getSession();
      return data.session;
    },
    async getAccessToken() {
      const { data } = await client.auth.getSession();
      const s = data.session;
      if (!s) return null;
      // Refresh proactively if the token expires within 60 s.
      if (s.expires_at && s.expires_at * 1000 - Date.now() < 60_000) {
        const { data: r, error } = await client.auth.refreshSession();
        if (error || !r.session) return null;
        return r.session.access_token;
      }
      return s.access_token;
    },
    async signIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password });
      return { error: error ? error.message : null };
    },
    async signUp(email, password) {
      const { data, error } = await client.auth.signUp({ email, password });
      if (error) return { error: error.message, needsConfirmation: false };
      return { error: null, needsConfirmation: !data.session };
    },
    async signOut() {
      await client.auth.signOut();
      await clearSessionState();
    },
    onChange(cb) {
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        cb(session?.user ? { id: session.user.id, email: session.user.email ?? null } : null);
      });
      return () => data.subscription.unsubscribe();
    },
  };
  return singleton;
}
