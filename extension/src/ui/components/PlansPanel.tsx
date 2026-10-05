import { useState } from 'react';
import { ApiError } from '@/lib/api';
import { useApp } from '../AppContext';
import { IconCheck, IconLock } from './icons';
import { Banner, Button, Card, Chip } from './primitives';

/** Prices use Latin digits with the currency's home locale (₹149, not ১৪৯₹) so they match the checkout page. */
const PRICE_LOCALE: Record<string, string> = { INR: 'en-IN', BDT: 'en-IN', USD: 'en-US', EUR: 'de-DE' };
function money(amountMinor: number, currency: string, _locale: string): string {
  try {
    return new Intl.NumberFormat(PRICE_LOCALE[currency] ?? 'en', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amountMinor / 100);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(0)}`;
  }
}

/** Free / Monthly / Yearly comparison + account billing state. Nothing here grants access. */
export function PlansPanel() {
  const { tr, plans, billing, user, api, refreshBilling, learning } = useApp();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!plans || plans.model === 'credits') return null;
  const tier = billing?.tier ?? 'free';
  const currentPlan = tier === 'premium' ? (billing?.plan ?? 'monthly') : 'free';

  const choose = async (plan: 'monthly' | 'yearly') => {
    if (!user) {
      setMsg(tr('plans.signInFirst'));
      return;
    }
    setBusy(plan);
    setMsg(null);
    try {
      const r = await api.billing.checkout(plan);
      window.open(r.url, '_blank', 'noopener');
      setMsg(r.note);
    } catch (e) {
      setMsg(e instanceof ApiError && e.code === 'billing_disabled' ? tr('plans.checkoutOff') : e instanceof Error ? e.message : tr('error.generic'));
    } finally {
      setBusy(null);
    }
  };
  const cancel = async () => {
    if (!confirm(tr('plans.cancelConfirm'))) return;
    setBusy('cancel');
    try {
      await api.billing.cancel();
      setMsg(tr('plans.cancelRequested'));
      refreshBilling();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : tr('error.generic'));
    } finally {
      setBusy(null);
    }
  };

  const yearlyPerMonth = (p: (typeof plans.plans)[number]) => (p.id === 'yearly' && p.price ? money(Math.round(p.price.amountMinor / 12), p.price.currency, learning.locale) : null);

  return (
    <Card title={tr('settings.plans')}>
      <p className="mb-2 text-xs" style={{ color: 'var(--text-2)' }}>
        {tr('plans.intro')}
      </p>
      {!plans.checkoutEnabled && (
        <div className="mb-2">
          <Banner tone="info">{tr('plans.checkoutOff')}</Banner>
        </div>
      )}
      {billing?.renewsAt && (
        <p className="mb-2 text-xs" style={{ color: 'var(--text-2)' }}>
          {billing.cancelled ? tr('plans.cancelled', { date: new Date(billing.renewsAt).toLocaleDateString(learning.locale) }) : tr('plans.renews', { date: new Date(billing.renewsAt).toLocaleDateString(learning.locale) })}
        </p>
      )}
      <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
        {plans.plans.map((p) => {
          const isCurrent = p.id === currentPlan;
          const featured = p.id === 'yearly' && !!p.price;
          const perMonth = yearlyPerMonth(p);
          return (
            <div key={p.id} className={`plan ${isCurrent ? 'current' : ''} ${featured ? 'featured' : ''}`}>
              {featured && <span className="ribbon">{tr('plans.popular')}</span>}
              <div className="flex items-center justify-between gap-1">
                <span className="text-[13px] font-semibold">{tr(`plans.${p.id}` as const)}</span>
                {isCurrent && <Chip tone="accent">{tr('plans.current')}</Chip>}
              </div>
              <div className="mt-1.5 price" style={{ color: p.price ? 'var(--text)' : 'var(--text-3)' }}>
                {p.price ? (
                  p.price.amountMinor === 0 ? (
                    tr('plans.free')
                  ) : (
                    <>
                      {money(p.price.amountMinor, p.price.currency, learning.locale)} <small>{p.id === 'yearly' ? tr('plans.perYear') : tr('plans.perMonth')}</small>
                    </>
                  )
                ) : (
                  <span className="text-[13px] font-medium">{tr('plans.priceUnset')}</span>
                )}
              </div>
              {perMonth && (
                <p className="text-[11.5px]" style={{ color: 'var(--text-3)' }}>
                  ≈ {perMonth} {tr('plans.perMonth')}
                </p>
              )}
              {p.id === 'yearly' && p.discountPercentVsMonthly != null && (
                <div className="mt-1">
                  <Chip tone="teal">{tr('plans.save', { pct: p.discountPercentVsMonthly })}</Chip>
                </div>
              )}
              <ul className="feature-list mt-2.5 flex flex-col gap-1">
                <li>
                  <IconCheck size={14} />
                  <span>{tr('plans.quota', { ai: p.quota.ai_requests ?? 0, chars: (p.quota.translate_chars ?? 0).toLocaleString('en-IN') })}</span>
                </li>
                <li>
                  <IconCheck size={14} />
                  <span>{tr('plans.feature.stuck')}</span>
                </li>
                <li>
                  <IconCheck size={14} />
                  <span>{tr('plans.feature.practice')}</span>
                </li>
                <li>
                  <IconCheck size={14} />
                  <span>{p.features.includes('revision_cloud') ? tr('plans.cloud') : tr('plans.feature.local')}</span>
                </li>
                <li>
                  <IconCheck size={14} style={{ color: p.ads ? 'var(--text-3)' : undefined }} />
                  <span>{p.ads ? tr('plans.ads') : tr('plans.noAds')}</span>
                </li>
              </ul>
              {p.renewal && (
                <p className="mt-2 text-[11px]" style={{ color: 'var(--text-3)' }}>
                  {p.renewal}
                </p>
              )}
              {p.id !== 'free' && !isCurrent && (
                <div className="mt-2.5">
                  <Button size="md" variant={featured ? 'primary' : 'secondary'} className="w-full" onClick={() => choose(p.id as 'monthly' | 'yearly')} disabled={!plans.checkoutEnabled || !p.price} busy={busy === p.id}>
                    {tr('plans.choose', { plan: tr(`plans.${p.id}` as const) })}
                  </Button>
                </div>
              )}
              {p.id !== 'free' && isCurrent && !billing?.cancelled && (
                <div className="mt-2.5">
                  <Button size="sm" onClick={cancel} busy={busy === 'cancel'}>
                    {tr('plans.cancel')}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-2.5 inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-3)' }}>
        <IconLock size={12} /> {tr('plans.secure')}
      </p>
      <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
        {tr('plans.afterQuota')}
      </p>
      {msg && (
        <div className="mt-2">
          <Banner tone="info">{msg}</Banner>
        </div>
      )}
    </Card>
  );
}

/** Free-tier sponsorship slot: shows only when the backend has real configured content. */
export function SponsorSlot() {
  const { tr, billing } = useApp();
  const slot = billing?.sponsorSlot;
  if (!billing?.adsEnabled || !slot?.enabled || !slot.title || !slot.url) return null;
  return (
    <a href={slot.url} target="_blank" rel="noopener sponsored" className="card-2 block px-3 py-2 text-xs no-underline" style={{ color: 'var(--text-2)' }}>
      <span className="chip mr-1.5">{tr('sponsor.label')}</span>
      <span className="font-medium" style={{ color: 'var(--text)' }}>
        {slot.title}
      </span>
      {slot.body && <span> — {slot.body}</span>}
    </a>
  );
}
