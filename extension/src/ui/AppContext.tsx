import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { type Api, type BillingStatus, type Health, type Plans, type Usage, createApi } from '@/lib/api';
import { type Auth, type AuthUser, createAuth } from '@/lib/auth';
import { type Translate, t } from '@/lib/i18n';
import { LANGUAGES, type LanguageInfo, getLanguage, mergeRegistry } from '@/lib/languages';
import { DEFAULT_PREFERENCES, type Preferences, getItem, onItemChange, setItem } from '@/lib/storage';

interface AppState {
  prefs: Preferences;
  setPrefs: (patch: Partial<Preferences>) => Promise<void>;
  /** Interface translator (UI language). */
  tr: Translate;
  /** Learning language info (content language). */
  learning: LanguageInfo;
  languages: LanguageInfo[];
  registry: Map<string, LanguageInfo>;
  auth: Auth;
  user: AuthUser | null;
  api: Api;
  health: Health | null | 'unreachable';
  refreshHealth: () => void;
  online: boolean;
  usage: Usage | null;
  setRemaining: (remaining: Record<string, number> | undefined) => void;
  refreshUsage: () => void;
  plans: Plans | null;
  billing: BillingStatus | null;
  refreshBilling: () => void;
}

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

async function getGuestAuthHeader(api: Api | null): Promise<string | null> {
  const cached = await getItem('guestToken');
  if (cached && cached.expiresAt > Date.now() + 60_000) return `Bearer ${cached.token}`;
  if (!api) return null;
  try {
    // Renewing with the expired token keeps the same guest id, so trial/purchased credits survive rotation.
    const renewing = cached?.token ? createApi({ getAuthHeader: async () => `Bearer ${cached.token}` }) : api;
    const tok = await renewing.guestToken();
    await setItem('guestToken', { token: tok.token, expiresAt: tok.expiresAt });
    return `Bearer ${tok.token}`;
  } catch {
    return null;
  }
}

function applyTheme(theme: Preferences['theme']) {
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefsState] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [health, setHealth] = useState<Health | null | 'unreachable'>(null);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [registry, setRegistry] = useState<Map<string, LanguageInfo>>(() => mergeRegistry(null));
  const [usage, setUsage] = useState<Usage | null>(null);
  const [plans, setPlans] = useState<Plans | null>(null);
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const auth = useMemo(() => createAuth(), []);

  const api = useMemo(() => {
    const bare = createApi({ getAuthHeader: async () => null });
    return createApi({
      getAuthHeader: async () => {
        const token = await auth.getAccessToken();
        if (token) return `Bearer ${token}`;
        return getGuestAuthHeader(bare);
      },
      // A guest token the server no longer accepts (secret rotated, server renamed) is discarded and re-minted once.
      onUnauthorized: async () => {
        if (await auth.getAccessToken()) return false;
        await setItem('guestToken', null);
        return (await getGuestAuthHeader(bare)) !== null;
      },
    });
  }, [auth]);

  useEffect(() => {
    getItem('preferences').then((p) => {
      setPrefsState(p);
      applyTheme(p.theme);
    });
    return onItemChange('preferences', (p) => {
      setPrefsState(p);
      applyTheme(p.theme);
    });
  }, []);

  useEffect(() => {
    auth.getSession().then((s) => setUser(s?.user ? { id: s.user.id, email: s.user.email ?? null } : null));
    return auth.onChange(setUser);
  }, [auth]);

  const refreshHealth = useCallback(() => {
    api.health().then(setHealth, () => setHealth('unreachable'));
    api.languages().then((r) => setRegistry(mergeRegistry(r.languages)), () => {});
    api.plans().then(setPlans, () => {});
  }, [api]);
  useEffect(refreshHealth, [refreshHealth]);

  const refreshUsage = useCallback(() => {
    api.usage().then(setUsage, () => {});
  }, [api]);
  const refreshBilling = useCallback(() => {
    api.billing.status().then(setBilling, () => setBilling(null));
  }, [api]);
  useEffect(() => {
    refreshUsage();
    refreshBilling();
  }, [refreshUsage, refreshBilling, user, health]);

  const setRemaining = useCallback((remaining: Record<string, number> | undefined) => {
    if (!remaining) return;
    setUsage((u) => (u ? { ...u, remaining: { ...u.remaining, ...remaining } } : u));
  }, []);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const setPrefs = useCallback(
    async (patch: Partial<Preferences>) => {
      const next = { ...prefs, ...patch };
      setPrefsState(next);
      applyTheme(next.theme);
      await setItem('preferences', next);
    },
    [prefs],
  );

  const languages = useMemo(() => LANGUAGES.map((l) => registry.get(l.code) ?? l), [registry]);
  const learning = getLanguage(prefs.contentLanguage, registry) ?? languages[1]!;

  const value: AppState = {
    prefs,
    setPrefs,
    tr: t(prefs.uiLanguage),
    learning,
    languages,
    registry,
    auth,
    user,
    api,
    health,
    refreshHealth,
    online,
    usage,
    setRemaining,
    refreshUsage,
    plans,
    billing,
    refreshBilling,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
