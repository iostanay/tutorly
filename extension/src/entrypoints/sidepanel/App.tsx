import { useCallback, useEffect, useState } from 'react';
import type { QuizQuestion } from '@/lib/api';
import type { Passage } from '@/lib/passage';
import { useApp } from '@/ui/AppContext';
import { ContextStrip } from '@/ui/components/ContextStrip';
import { IconBook, IconBookmark, IconCards, IconGear, IconPencil, IconSpark } from '@/ui/components/icons';
import { LearnTab } from '@/ui/components/LearnTab';
import { SponsorSlot } from '@/ui/components/PlansPanel';
import { PracticeTab, type PracticeRequestInput } from '@/ui/components/PracticeTab';
import { RevisionTab } from '@/ui/components/RevisionTab';
import { SavedTab, addVocabulary } from '@/ui/components/SavedTab';
import { SettingsTab } from '@/ui/components/SettingsTab';
import { Banner } from '@/ui/components/primitives';
import { useCaptions } from '@/ui/hooks/useCaptions';
import { useLearningCard } from '@/ui/hooks/useLearningCard';
import { useNotes } from '@/ui/hooks/useNotes';
import { useRevision } from '@/ui/hooks/useRevision';
import { useVideoContext } from '@/ui/hooks/useVideoContext';

type Tab = 'learn' | 'practice' | 'revision' | 'saved' | 'settings';

export function App() {
  const { tr, online, health, prefs, api, learning, revisionBadge } = useAppWithBadge();
  const video = useVideoContext();
  const captions = useCaptions(video);
  const notes = useNotes();
  const learn = useLearningCard();
  const revision = useRevision();
  const [tab, setTab] = useState<Tab>('learn');
  const [practiceReq, setPracticeReq] = useState<PracticeRequestInput | null>(null);
  const [question, setQuestion] = useState<QuizQuestion | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Document language/direction follow the interface language; content blocks carry their own.
  useEffect(() => {
    document.documentElement.lang = prefs.uiLanguage;
  }, [prefs.uiLanguage]);

  const openAt = useCallback(
    async (videoId: string, ms: number) => {
      try {
        if (video.context?.videoId === videoId) {
          await video.send({ type: 'SEEK', videoId, ms }, 'OK');
          return;
        }
      } catch {
        /* fall through */
      }
      await chrome.runtime.sendMessage({ type: 'OPEN_VIDEO_AT', videoId, ms });
    },
    [video],
  );
  const onSeek = useCallback(
    (ms: number) => {
      const id = captions.source?.videoId ?? video.context?.videoId;
      if (id) openAt(id, ms);
    },
    [captions.source?.videoId, openAt, video.context?.videoId],
  );

  const onPause = useCallback(() => {
    if (video.context?.videoId) video.send({ type: 'PAUSE' }, 'OK').catch(() => {});
  }, [video]);

  const onPractice = (passage: Passage) => {
    const src = captions.source;
    if (!src) return;
    setPracticeReq({ passage, source: src, videoId: src.videoId, videoTitle: video.context?.title ?? null, videoUrl: video.context?.url ?? null, epoch: video.context?.epoch ?? -1, nonce: Date.now() });
    setTab('practice');
  };

  const onAddVocab = async (term: string) => {
    const ctx = captions.selectedCues.map((c) => c.text).join(' ') || learn.card?.passage.cues.map((c) => c.text).join(' ') || term;
    try {
      const r = await api.explain({
        passage: [{ id: 'term', startMs: null, endMs: null, text: term }],
        contextBefore: [{ id: 'ctx', startMs: null, endMs: null, text: ctx.slice(0, 1500) }],
        contextAfter: [],
        mode: 'simple',
        targetLanguage: prefs.contentLanguage,
        sourceLanguage: captions.source?.sourceLanguage ?? null,
        videoTitle: video.context?.title ?? null,
        provenance: captions.source?.provenance ?? 'pasted_text',
        scope: 'untimed',
        requestId: crypto.randomUUID(),
      });
      await addVocabulary({ term, meaning: r.explanation, language: prefs.contentLanguage, sourceLanguage: captions.source?.sourceLanguage ?? null, context: ctx.slice(0, 300), videoId: captions.source?.videoId ?? null });
      setToast(`✓ ${term}`);
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    }
    setTimeout(() => setToast(null), 2500);
  };

  const tabs: Array<[Tab, string, React.ReactNode, number?]> = [
    ['learn', tr('tabs.learn'), <IconBook key="i" size={17} />],
    ['practice', tr('tabs.practice'), <IconPencil key="i" size={17} />],
    ['revision', tr('tabs.revision'), <IconCards key="i" size={17} />, revisionBadge(revision.due.length)],
    ['saved', tr('tabs.saved'), <IconBookmark key="i" size={17} />],
    ['settings', tr('tabs.settings'), <IconGear key="i" size={17} />],
  ];

  return (
    <div className="flex min-h-screen flex-col" dir="ltr">
      <header className="sticky top-0 z-10 px-3 pt-2.5 pb-2 backdrop-blur" style={{ background: 'color-mix(in srgb, var(--bg) 90%, transparent)', borderBottom: '1px solid var(--border)' }}>
        <div className="mb-2 flex items-center justify-between">
          <h1 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
            <span className="brand-mark" aria-hidden="true">
              <IconSpark size={15} />
            </span>
            {tr('app.name')}
          </h1>
          <span className="chip chip-accent" lang={learning.code} title={tr('context.language')}>
            {learning.nativeName}
          </span>
        </div>
        <ContextStrip video={video} source={captions.source} />
        <nav aria-label="Sections" className="tabbar mt-2" role="tablist">
          {tabs.map(([id, label, icon, badge]) => (
            <button key={id} role="tab" type="button" aria-selected={tab === id} aria-controls={`panel-${id}`} onClick={() => setTab(id)} className="focus-ring tab">
              {icon}
              <span className="truncate" style={{ maxWidth: '100%' }}>
                {label}
              </span>
              {badge ? <span className="badge">{badge}</span> : null}
            </button>
          ))}
        </nav>
      </header>
      <main className="flex-1 p-3">
        {!online && (
          <div className="mb-3">
            <Banner tone="warn">{tr('context.offline')}</Banner>
          </div>
        )}
        {health === 'unreachable' && online && (
          <div className="mb-3">
            <Banner tone="error">{tr('context.backendDown')}</Banner>
          </div>
        )}
        {toast && (
          <div className="mb-3">
            <Banner tone="success">{toast}</Banner>
          </div>
        )}
        <div className="mb-3">
          <SponsorSlot />
        </div>
        {/* Panels stay mounted so results/selection survive switching tabs. */}
        <div id="panel-learn" role="tabpanel" hidden={tab !== 'learn'}>
          <LearnTab video={video} captions={captions} notes={notes} learn={learn} onSeek={onSeek} onPause={onPause} onPractice={onPractice} question={question} />
        </div>
        <div id="panel-practice" role="tabpanel" hidden={tab !== 'practice'}>
          <PracticeTab request={practiceReq} revision={revision} onQuestion={setQuestion} onSeek={onSeek} onPause={onPause} />
        </div>
        <div id="panel-revision" role="tabpanel" hidden={tab !== 'revision'}>
          <RevisionTab revision={revision} onOpen={openAt} />
        </div>
        <div id="panel-saved" role="tabpanel" hidden={tab !== 'saved'}>
          <SavedTab notes={notes} onOpen={openAt} onAddVocab={onAddVocab} />
        </div>
        <div id="panel-settings" role="tabpanel" hidden={tab !== 'settings'}>
          <SettingsTab />
        </div>
      </main>
    </div>
  );
}

function useAppWithBadge() {
  const app = useApp();
  return { ...app, revisionBadge: (n: number) => (n > 0 ? n : undefined) };
}
