import { useApp } from '@/ui/AppContext';
import { IconHand, IconSpark } from '@/ui/components/icons';
import { Banner, Button, LanguageSelect } from '@/ui/components/primitives';

/** Entry popup: open the panel, quick language switch, server status. */
export function Popup() {
  const { prefs, setPrefs, tr, health, user, languages, learning } = useApp();
  const openPanel = async () => {
    const win = await chrome.windows.getCurrent();
    if (win.id !== undefined) await chrome.sidePanel.open({ windowId: win.id });
    window.close();
  };
  return (
    <main className="flex flex-col gap-3 p-3">
      <header className="flex items-center gap-2">
        <span className="brand-mark" aria-hidden="true">
          <IconSpark size={15} />
        </span>
        <div>
          <h1 className="text-base font-semibold tracking-tight">{tr('app.name')}</h1>
          <p className="text-xs" style={{ color: 'var(--text-3)' }}>
            {tr('app.tagline')}
          </p>
        </div>
      </header>
      <Button variant="primary" size="lg" onClick={openPanel}>
        <IconHand size={18} /> {tr('stuck.button')}
      </Button>
      <LanguageSelect id="popup-language" label={tr('settings.learningLanguage')} value={prefs.contentLanguage} onChange={(c) => setPrefs({ contentLanguage: c })} languages={languages} />
      {health === 'unreachable' && <Banner tone="error">{tr('context.backendDown')}</Banner>}
      {health && health !== 'unreachable' && health.providerMode === 'fixture' && <Banner tone="warn">FIXTURE MODE</Banner>}
      <p className="text-xs" style={{ color: 'var(--text-3)' }}>
        {user ? user.email ?? user.id : tr('auth.guest')} · <span lang={learning.code}>{learning.nativeName}</span>
      </p>
    </main>
  );
}
