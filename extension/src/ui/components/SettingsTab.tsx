import { useState } from 'react';
import { BACKEND_ORIGIN } from '@/lib/api';
import { UI_LOCALES } from '@/lib/languages';
import { useApp } from '../AppContext';
import { CreditsPanel } from './CreditsPanel';
import { PlansPanel } from './PlansPanel';
import { IconLaptop, IconMoon, IconSun } from './icons';
import { Banner, Button, Card, Chip, LanguageSelect } from './primitives';

export function SettingsTab() {
  const { prefs, setPrefs, tr, learning, languages, auth, user, api, health, refreshHealth, usage } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setAuthMsg(null);
    try {
      if (mode === 'signin') setAuthMsg((await auth.signIn(email, password)).error);
      else {
        const r = await auth.signUp(email, password);
        setAuthMsg(r.error ?? (r.needsConfirmation ? tr('auth.confirm') : null));
      }
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  const caps = learning.capabilities;
  const capRow = (key: 'translate' | 'explain' | 'practice', label: string) => (
    <li className="flex items-center justify-between text-[13px]">
      <span>{label}</span>
      <Chip tone={caps[key] ? 'teal' : 'warn'}>{caps[key] ? tr('settings.cap.on') : tr('settings.cap.off')}</Chip>
    </li>
  );

  return (
    <div className="flex flex-col gap-3">
      <Card title={tr('settings.heading')}>
        <div className="flex flex-col gap-2">
          <LanguageSelect id="settings-learning-language" label={tr('settings.learningLanguage')} value={prefs.contentLanguage} onChange={(c) => setPrefs({ contentLanguage: c })} languages={languages} />
          <label htmlFor="ui-language" className="flex flex-col gap-1 text-xs font-medium" style={{ color: 'var(--text-2)' }}>
            {tr('settings.uiLanguage')}
            <select id="ui-language" value={prefs.uiLanguage} onChange={(e) => setPrefs({ uiLanguage: e.target.value })} className="focus-ring rounded-lg px-2 py-1.5 text-sm" style={{ background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border-strong)' }}>
              {languages
                .filter((l) => UI_LOCALES.includes(l.code))
                .map((l) => (
                  <option key={l.code} value={l.code} lang={l.code}>
                    {l.nativeName}
                  </option>
                ))}
            </select>
            <span className="font-normal" style={{ color: 'var(--text-3)' }}>
              {tr('settings.uiNote')}
            </span>
          </label>
          <div className="flex flex-col gap-1 text-xs font-medium" style={{ color: 'var(--text-2)' }}>
            {tr('settings.theme')}
            <div className="flex gap-1" role="radiogroup" aria-label={tr('settings.theme')}>
              {(['system', 'light', 'dark'] as const).map((th) => (
                <Button key={th} size="sm" variant={prefs.theme === th ? 'primary' : 'secondary'} role="radio" aria-checked={prefs.theme === th} onClick={() => setPrefs({ theme: th })}>
                  {th === 'system' ? <IconLaptop size={13} /> : th === 'light' ? <IconSun size={13} /> : <IconMoon size={13} />} {tr(`settings.theme.${th}` as const)}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <Card title={tr('settings.capabilities', { lang: learning.nativeName })}>
        <ul className="flex flex-col gap-1">
          {capRow('translate', tr('settings.cap.translate'))}
          {capRow('explain', tr('settings.cap.explain'))}
          {capRow('practice', tr('settings.cap.practice'))}
        </ul>
        {!caps.verifiedLive && (
          <p className="mt-2 text-xs" style={{ color: 'var(--text-3)' }}>
            {tr('settings.cap.unverified')}
          </p>
        )}
      </Card>

      <Card title={tr('settings.account')}>
        {!auth.configured && <Banner tone="info">{tr('auth.notConfigured')}</Banner>}
        {auth.configured && user && (
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm">{user.email ?? user.id}</span>
            <Button size="sm" onClick={() => auth.signOut()}>
              {tr('auth.signOut')}
            </Button>
          </div>
        )}
        {auth.configured && !user && (
          <form onSubmit={submit} className="flex flex-col gap-2">
            <p className="text-xs" style={{ color: 'var(--text-3)' }}>
              {tr('auth.guest')}
            </p>
            <label className="flex flex-col gap-1 text-xs font-medium">
              {tr('auth.email')}
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="focus-ring rounded-lg px-2 py-1.5 text-sm" style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)' }} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              {tr('auth.password')}
              <input type="password" required minLength={8} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} className="focus-ring rounded-lg px-2 py-1.5 text-sm" style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)' }} />
            </label>
            {authMsg && <Banner tone="info">{authMsg}</Banner>}
            <div className="flex gap-2">
              <Button type="submit" variant="primary" size="sm" busy={busy}>
                {mode === 'signin' ? tr('auth.signIn') : tr('auth.signUp')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>
                {mode === 'signin' ? tr('auth.signUp') : tr('auth.signIn')}
              </Button>
            </div>
          </form>
        )}
        {user && (
          <div className="mt-3 border-t pt-2" style={{ borderColor: 'var(--border)' }}>
            <Button
              variant="danger"
              size="sm"
              onClick={async () => {
                if (!confirm(tr('settings.deleteConfirm'))) return;
                try {
                  await api.account.deleteAll();
                  await auth.signOut();
                } catch (e) {
                  setAuthMsg(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              {tr('settings.deleteData')}
            </Button>
          </div>
        )}
      </Card>

      <CreditsPanel />
      <PlansPanel />

      <Card title={tr('settings.usage')}>
        {usage ? (
          <ul className="text-sm">
            <li className="text-xs" style={{ color: 'var(--text-3)' }}>
              {usage.tier} · {usage.period}
            </li>
            {usage.credits?.enabled && (
              <li className="flex justify-between">
                <span>{tr('credits.heading')}</span>
                <span className="mono">{usage.remaining.credits ?? usage.credits.balance}</span>
              </li>
            )}
            {Object.keys(usage.limits).map((k) => (
              <li key={k} className="flex justify-between">
                <span>{k === 'ai_requests' ? tr('usage.ai') : tr('usage.chars')}</span>
                <span className="mono">
                  {usage.used[k] ?? 0} / {usage.limits[k]}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs" style={{ color: 'var(--text-3)' }}>
            {tr('common.loading')}
          </p>
        )}
      </Card>

      <Card title={tr('settings.server')} aside={<Button variant="ghost" size="sm" onClick={refreshHealth}>{tr('common.check')}</Button>}>
        <p className="mono text-xs" style={{ color: 'var(--text-3)' }}>
          {BACKEND_ORIGIN}
        </p>
        {health === null && <p className="text-xs">{tr('common.loading')}</p>}
        {health === 'unreachable' && <Banner tone="error">{tr('context.backendDown')}</Banner>}
        {health && health !== 'unreachable' && (
          <p className="text-xs">
            v{health.version} · {health.providerMode === 'fixture' ? 'FIXTURE MODE' : 'live'} · translation {health.features.translation ? 'on' : 'off'} · explanation {health.features.explanation ? 'on' : 'off'} · auth {health.features.auth ? 'on' : 'off'}
          </p>
        )}
      </Card>
    </div>
  );
}
