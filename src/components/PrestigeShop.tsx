"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { SpendLifeConfirmModal } from "@/components/SpendLifeConfirmModal";
import {
  formatCountdownClock,
  formatDurationSeconds,
} from "@/lib/formatDuration";
import {
  PRESTIGE_CATALOG,
  VIP_ENTRY_FEE_T,
  applyPrestigePurchase,
  getPrestigeItem,
  readPrestigeSnapshot,
  writeEquippedFlair,
  writeEquippedTitle,
  writeVipPref,
  type PrestigeItem,
  type PrestigeSnapshot,
} from "@/lib/prestige";
import { readTradeConfirmEnabled } from "@/lib/playerStats";

function confirmEnabled(): boolean {
  return readTradeConfirmEnabled();
}

export type PrestigeShopProps = {
  onChange?: (snap: PrestigeSnapshot) => void;
};

export function PrestigeShop({ onChange }: PrestigeShopProps) {
  const { t, locale } = useI18n();
  const life = useLife();
  const [snap, setSnap] = useState<PrestigeSnapshot>(() =>
    typeof window === "undefined"
      ? {
          owned: [],
          titleId: null,
          flairId: null,
          wastedT: 0,
          vipPref: false,
          hasVipPass: false,
        }
      : readPrestigeSnapshot()
  );
  const [pending, setPending] = useState<PrestigeItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const refresh = useCallback(() => {
    const next = readPrestigeSnapshot();
    setSnap(next);
    onChange?.(next);
  }, [onChange]);

  useEffect(() => {
    refresh();
  }, [refresh, life.flash]);

  function kindLabel(kind: PrestigeItem["kind"]): string {
    if (kind === "title") return t("prestigeKindTitle");
    if (kind === "flair") return t("prestigeKindFlair");
    return t("prestigeKindPass");
  }

  function executeBuy(item: PrestigeItem) {
    if (life.isDead) {
      setError(t("prestigeDeadBlocked"));
      return;
    }
    if (life.remainingTimeT < item.costT) {
      setError(t("prestigeInsufficient"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      life.adjustLifeSeconds(-item.costT);
      applyPrestigePurchase(item.id);
      setFlash(`${t("prestigeBuy")} · ${t(item.nameKey)}`);
      setPending(null);
      refresh();
    } finally {
      setBusy(false);
    }
  }

  function requestBuy(item: PrestigeItem) {
    setError(null);
    setFlash(null);
    if (life.isDead) {
      setError(t("prestigeDeadBlocked"));
      return;
    }
    if (life.remainingTimeT < item.costT) {
      setError(t("prestigeInsufficient"));
      return;
    }
    if (snap.owned.includes(item.id)) {
      // Re-equip only
      if (item.kind === "title") {
        writeEquippedTitle(item.id);
        refresh();
      } else if (item.kind === "flair") {
        writeEquippedFlair(item.id);
        refresh();
      }
      setFlash(`${t("prestigeEquip")} · ${t(item.nameKey)}`);
      return;
    }
    if (!confirmEnabled()) {
      executeBuy(item);
      return;
    }
    setPending(item);
  }

  return (
    <section className="mt-8 overflow-hidden border border-[color:var(--line)] bg-[color:var(--market-panel)]">
      <div className="flex items-baseline justify-between gap-2 border-b border-[color:var(--line)] bg-[color:var(--market-inset)] px-3 py-2">
        <div>
          <p className="font-display text-2xl tracking-[0.04em] text-[color:var(--ink)]">
            {t("prestigeShopTitle")}
          </p>
          <p className="mt-0.5 text-[11px] text-[color:var(--muted)]">
            {t("prestigeShopLead")}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[9px] uppercase tracking-[0.14em] text-[color:var(--muted)]">
            {t("prestigeWastedLabel")}
          </p>
          <p className="font-mono text-sm font-semibold tabular-nums text-[color:var(--accent)]">
            {formatDurationSeconds(snap.wastedT, locale)}
          </p>
        </div>
      </div>

      {snap.titleId ? (
        <div className="flex items-center gap-2 border-b border-[color:var(--line)] px-3 py-2">
          <span
            className="px-2 py-0.5 text-[11px] font-bold tracking-wide text-[color:var(--death-ink)]"
            style={{
              background: getPrestigeItem(snap.titleId)?.accent ?? "#b4142a",
            }}
          >
            {t(getPrestigeItem(snap.titleId)!.nameKey)}
          </span>
          <span className="text-[10px] text-[color:var(--muted)]">
            {t("prestigeEquipped")}
          </span>
        </div>
      ) : null}

      <ul className="divide-y divide-[color:var(--line)]">
        {PRESTIGE_CATALOG.map((item) => {
          const owned = snap.owned.includes(item.id);
          const equipped =
            (item.kind === "title" && snap.titleId === item.id) ||
            (item.kind === "flair" && snap.flairId === item.id);
          return (
            <li key={item.id} className="px-3 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[color:var(--death-ink)]"
                      style={{ background: item.accent }}
                    >
                      {kindLabel(item.kind)}
                    </span>
                    {owned ? (
                      <span className="text-[9px] font-semibold uppercase tracking-wider text-[color:var(--muted)]">
                        {t("prestigeOwned")}
                      </span>
                    ) : null}
                    {equipped ? (
                      <span className="text-[9px] font-semibold uppercase tracking-wider text-[color:var(--accent)]">
                        {t("prestigeEquipped")}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[color:var(--ink)]">
                    {t(item.nameKey)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[color:var(--muted)]">
                    {t(item.blurbKey)}
                  </p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-[color:var(--danger)]">
                    {t("prestigeCost")}{" "}
                    {formatDurationSeconds(item.costT, locale)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={life.isDead || busy || (owned && equipped)}
                  onClick={() => requestBuy(item)}
                  className="shrink-0 min-h-10 border border-[color:var(--accent)] bg-[color:var(--accent)] px-3 py-2 text-xs font-semibold text-[color:var(--death-ink)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {owned ? t("prestigeEquip") : t("prestigeBuy")}
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="border-t border-[color:var(--line)] px-3 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[color:var(--ink)]">
              {t("prestigeVipToggle")}
            </p>
            <p className="mt-0.5 text-[11px] text-[color:var(--muted)]">
              {t("prestigeVipToggleHint", {
                fee: formatDurationSeconds(VIP_ENTRY_FEE_T, locale),
              })}
            </p>
            {!snap.hasVipPass ? (
              <p className="mt-1 text-[11px] text-[color:var(--danger)]">
                {t("prestigeVipNeedPass")}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            disabled={!snap.hasVipPass}
            aria-pressed={snap.vipPref && snap.hasVipPass}
            aria-label={t("prestigeVipToggle")}
            onClick={() => {
              writeVipPref(!snap.vipPref);
              refresh();
            }}
            className={`min-h-10 min-w-[4.5rem] border px-3 py-2 text-xs font-semibold ${
              snap.vipPref && snap.hasVipPass
                ? "border-[color:var(--accent)] bg-[color:var(--accent)] text-[color:var(--death-ink)]"
                : "border-[color:var(--line)] bg-[color:var(--surface)] text-[color:var(--muted)]"
            } disabled:opacity-40`}
          >
            {snap.vipPref ? "ON" : "OFF"}
          </button>
        </div>
      </div>

      {flash ? (
        <p className="border-t border-[color:var(--line)] px-3 py-2 font-mono text-sm text-[color:var(--gain)]">
          {flash}
        </p>
      ) : null}
      {error ? (
        <p
          className="border-t border-[color:var(--danger)]/30 px-3 py-2 text-sm text-[color:var(--danger)]"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <AnimatePresence>
        {pending ? (
          <SpendLifeConfirmModal
            title={t("prestigeConfirmTitle")}
            headline={t("prestigeConfirmBuy")}
            detail={`${t(pending.nameKey)} — ${t(pending.blurbKey)}`}
            costLabel={`−${formatDurationSeconds(pending.costT, locale)}`}
            remainingAfterLabel={formatCountdownClock(
              Math.max(0, (life.remainingTimeT - pending.costT) * 1_000)
            )}
            confirmLabel={t("prestigeBuy")}
            busy={busy}
            onConfirm={() => executeBuy(pending)}
            onCancel={() => setPending(null)}
          />
        ) : null}
      </AnimatePresence>
    </section>
  );
}

export default PrestigeShop;
