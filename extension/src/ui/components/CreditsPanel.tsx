import { useState } from "react";
import { ApiError } from "@/lib/api";
import { useApp } from "../AppContext";
import { IconCheck, IconLock } from "./icons";
import { Banner, Button, Card, Chip } from "./primitives";

/** Prices in the currency's own locale with Latin digits ($4.99, not ৪.৯৯$). */
const PRICE_LOCALE: Record<string, string> = {
  USD: "en-US",
  INR: "en-IN",
  EUR: "de-DE",
  GBP: "en-GB",
};
export function money(
  amountMinor: number,
  currency: string,
  digits = 2,
): string {
  try {
    return new Intl.NumberFormat(PRICE_LOCALE[currency] ?? "en", {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amountMinor / 100);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(digits)}`;
  }
}

/** App Store builds (Safari) do not sell credits in-app; they only show the balance and where to buy. */
export const HIDE_PURCHASES: boolean =
  typeof __HIDE_PURCHASES__ !== "undefined" && __HIDE_PURCHASES__;
const CREDITS_URL: string =
  typeof __CREDITS_URL__ !== "undefined" ? __CREDITS_URL__ : "";

/** Credits model: one-time free trial, then prepaid packs. Nothing here grants credits — only the payment webhook does. */
export function CreditsPanel() {
  const { tr, plans, billing, usage, user, api, refreshUsage, refreshBilling } =
    useApp();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!plans || plans.model !== "credits") return null;
  const credits = billing?.credits ?? usage?.credits ?? null;
  const balance = usage?.remaining.credits ?? credits?.balance ?? 0;
  const trial = plans.trial?.credits ?? credits?.trialCredits ?? 0;
  const chars =
    plans.creditCosts?.translate_chars_per_credit ??
    credits?.costs.translate_chars_per_credit ??
    1000;
  const tone =
    balance === 0
      ? "empty"
      : balance <= Math.max(3, Math.round(trial * 0.2))
        ? "low"
        : "";

  const buy = async (packId: string) => {
    setBusy(packId);
    setMsg(null);
    try {
      const r = await api.billing.buyCredits(packId);
      window.open(r.url, "_blank", "noopener");
      setMsg(r.note);
      setTimeout(() => {
        refreshUsage();
        refreshBilling();
      }, 15000);
    } catch (e) {
      setMsg(
        e instanceof ApiError && e.code === "billing_disabled"
          ? tr("plans.checkoutOff")
          : e instanceof Error
            ? e.message
            : tr("error.generic"),
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      title={tr("credits.heading")}
      aside={
        <Chip tone={tone === "empty" ? "warn" : "teal"}>
          {tone === "empty"
            ? tr("credits.empty")
            : tone === "low"
              ? tr("credits.low")
              : tr("credits.ok")}
        </Chip>
      }
    >
      <div className="flex items-end justify-between gap-2">
        <div>
          <div
            className="price"
            style={{
              fontSize: 30,
              color: balance === 0 ? "var(--danger-text)" : "var(--text)",
            }}
          >
            {balance}
          </div>
          <p className="text-xs" style={{ color: "var(--text-2)" }}>
            {tr("credits.balance", { n: balance })}
          </p>
        </div>
        <div
          className="text-right text-[11px]"
          style={{ color: "var(--text-3)" }}
        >
          {tr("credits.trialNote", { n: trial })}
        </div>
      </div>
      <p className="mt-2 text-xs" style={{ color: "var(--text-2)" }}>
        {tr("credits.one", { chars: chars.toLocaleString("en-US") })}
      </p>
      <p className="mt-1 text-xs" style={{ color: "var(--text-3)" }}>
        {tr("credits.trial", { n: trial })}
      </p>

      {HIDE_PURCHASES ? (
        <div className="mt-3">
          <Banner tone="info">
            {tr("credits.webOnly")}
            {CREDITS_URL && (
              <>
                {" "}
                <a href={CREDITS_URL} target="_blank" rel="noopener">
                  {CREDITS_URL.replace(/^https?:\/\//, "")}
                </a>
              </>
            )}
          </Banner>
        </div>
      ) : (
        <>
          <p className="eyebrow mt-3 mb-1.5">{tr("credits.packs")}</p>
          {!plans.checkoutEnabled && (
            <div className="mb-2">
              <Banner tone="info">{tr("plans.checkoutOff")}</Banner>
            </div>
          )}
          <div
            className="grid gap-2"
            style={{
              gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            }}
          >
            {plans.packs.map((p, i) => {
              const featured = i === 1 && plans.packs.length >= 3;
              return (
                <div
                  key={p.id}
                  className={`plan ${featured ? "featured" : ""}`}
                >
                  {featured && (
                    <span className="ribbon">{tr("plans.popular")}</span>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold">{p.name}</span>
                    <span
                      className="text-xs"
                      style={{ color: "var(--text-3)" }}
                    >
                      {tr("credits.perCredit", {
                        price: money(p.perCreditMinor, p.price.currency, 3),
                      })}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="price">
                      {money(p.price.amountMinor, p.price.currency)}
                    </span>
                    <span
                      className="text-sm"
                      style={{ color: "var(--text-2)" }}
                    >
                      · {p.credits} credits
                    </span>
                  </div>
                  <ul className="feature-list mt-2 flex flex-col gap-1">
                    <li>
                      <IconCheck size={14} />
                      <span>{tr("plans.feature.stuck")}</span>
                    </li>
                    <li>
                      <IconCheck size={14} />
                      <span>{tr("plans.feature.practice")}</span>
                    </li>
                  </ul>
                  <div className="mt-2.5">
                    <Button
                      size="md"
                      variant={featured ? "primary" : "secondary"}
                      className="w-full"
                      onClick={() => buy(p.id)}
                      disabled={!plans.checkoutEnabled}
                      busy={busy === p.id}
                    >
                      {tr("credits.buy", { name: p.name })}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          <p
            className="mt-2.5 inline-flex items-center gap-1 text-[11px]"
            style={{ color: "var(--text-3)" }}
          >
            <IconLock size={12} /> {tr("plans.secure")}
          </p>
          <p className="text-[11px]" style={{ color: "var(--text-3)" }}>
            {tr("credits.after")}
          </p>
        </>
      )}
      {!user && (
        <p className="text-[11px]" style={{ color: "var(--warn-text)" }}>
          {tr("credits.guestWarning")}
        </p>
      )}
      <p className="text-[11px]" style={{ color: "var(--text-3)" }}>
        {tr("plans.afterQuota")}
      </p>
      {msg && (
        <div className="mt-2">
          <Banner tone="info">{msg}</Banner>
        </div>
      )}
    </Card>
  );
}
