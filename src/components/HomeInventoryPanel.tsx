"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import {
  INVENTORY_CATALOG,
  getInventoryCount,
  type InventoryItemId,
  type ActiveBuffs,
} from "@/lib/inventory";
import type { MessageKey } from "@/lib/i18n/messages";
import { springSoft, stampIn } from "@/lib/motion";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";

export type HomeInventoryPanelProps = {
  counts: Record<InventoryItemId, number>;
  buffs: ActiveBuffs;
  onUse: (id: InventoryItemId) => void;
  onAdGrant?: () => void;
  flash: string | null;
};

const SHORT_NAME: Record<InventoryItemId, MessageKey> = {
  loss_insurance_30: "itemLossInsuranceShort",
  abyss_stake_90: "itemAbyssStakeShort",
  dividend_cap_extend: "itemCapExtendShort",
  dividend_boost: "itemDivBoostShort",
  future_eye: "itemFutureEyeShort",
  time_pact: "itemTimePactShort",
};

const FULL_NAME: Record<InventoryItemId, MessageKey> = {
  loss_insurance_30: "itemLossInsurance",
  abyss_stake_90: "itemAbyssStake",
  dividend_cap_extend: "itemCapExtend",
  dividend_boost: "itemDivBoost",
  future_eye: "itemFutureEye",
  time_pact: "itemTimePact",
};

const BLURB: Record<InventoryItemId, MessageKey> = {
  loss_insurance_30: "itemLossInsuranceBlurb",
  abyss_stake_90: "itemAbyssStakeBlurb",
  dividend_cap_extend: "itemCapExtendBlurb",
  dividend_boost: "itemDivBoostBlurb",
  future_eye: "itemFutureEyeBlurb",
  time_pact: "itemTimePactBlurb",
};

function itemAccent(id: InventoryItemId): string {
  if (id === "loss_insurance_30") return "var(--accent)";
  if (id === "abyss_stake_90") return "#f43f5e";
  if (id === "dividend_cap_extend") return "var(--gain)";
  if (id === "dividend_boost") return "#e8b84a";
  if (id === "future_eye") return "#67e8f9";
  return "#c084fc";
}

function ItemIcon({ id, active }: { id: InventoryItemId; active?: boolean }) {
  const accent = itemAccent(id);
  return (
    <span
      className="relative flex h-14 w-14 items-center justify-center border"
      style={{
        borderColor: accent,
        background: `color-mix(in srgb, ${accent} 18%, #12161c)`,
        boxShadow: active
          ? `0 0 16px color-mix(in srgb, ${accent} 45%, transparent)`
          : undefined,
      }}
      aria-hidden
    >
      <svg viewBox="0 0 40 40" width="34" height="34" className="block">
        {id === "loss_insurance_30" ? (
          <>
            <path
              d="M20 5 L32 10 V20 C32 28 26 33 20 35 C14 33 8 28 8 20 V10 Z"
              fill="none"
              stroke={accent}
              strokeWidth="2.2"
            />
            <text
              x="20"
              y="23"
              textAnchor="middle"
              fill={accent}
              fontSize="11"
              fontWeight="700"
              fontFamily="var(--font-mono)"
            >
              30%
            </text>
          </>
        ) : null}
        {id === "abyss_stake_90" ? (
          <>
            <path
              d="M8 12 Q20 4 32 12 Q28 28 20 34 Q12 28 8 12 Z"
              fill="none"
              stroke={accent}
              strokeWidth="2.2"
            />
            <text
              x="20"
              y="23"
              textAnchor="middle"
              fill={accent}
              fontSize="10"
              fontWeight="700"
              fontFamily="var(--font-mono)"
            >
              90%
            </text>
          </>
        ) : null}
        {id === "dividend_cap_extend" ? (
          <>
            <path
              d="M8 28 H32"
              stroke={accent}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M12 28 V18 M20 28 V12 M28 28 V20"
              stroke={accent}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path d="M20 7 L24 13 H16 Z" fill={accent} />
          </>
        ) : null}
        {id === "dividend_boost" ? (
          <path d="M22 4 L12 22 H19 L17 36 L28 16 H21 Z" fill={accent} />
        ) : null}
        {id === "future_eye" ? (
          <>
            <ellipse
              cx="20"
              cy="20"
              rx="14"
              ry="9"
              fill="none"
              stroke={accent}
              strokeWidth="2.2"
            />
            <circle cx="20" cy="20" r="4.5" fill={accent} />
            <circle cx="21.5" cy="18.5" r="1.4" fill="#0b1220" />
          </>
        ) : null}
        {id === "time_pact" ? (
          <>
            <circle
              cx="20"
              cy="20"
              r="12"
              fill="none"
              stroke={accent}
              strokeWidth="2.2"
            />
            <path
              d="M20 12 V20 L26 24"
              fill="none"
              stroke={accent}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="M8 8 L12 11 M32 8 L28 11" stroke={accent} strokeWidth="1.8" />
          </>
        ) : null}
      </svg>
    </span>
  );
}

/**
 * Single Home entry: opens an inventory sheet of item icons.
 * Tap icon → detail popup (effect copy + use when consumable).
 */
export function HomeInventoryPanel({
  counts,
  buffs,
  onUse,
  onAdGrant,
  flash,
}: HomeInventoryPanelProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [detailId, setDetailId] = useState<InventoryItemId | null>(null);
  const now = Date.now();

  useEffect(() => {
    const onReset = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: string }>).detail?.tab;
      if (tab && tab !== "home") return;
      setDetailId(null);
      setOpen(false);
    };
    window.addEventListener("time-leak:tab-reset", onReset);
    return () => window.removeEventListener("time-leak:tab-reset", onReset);
  }, []);

  const totalOwned = useMemo(
    () =>
      INVENTORY_CATALOG.reduce(
        (sum, item) => sum + (counts[item.id] ?? getInventoryCount(item.id)),
        0
      ),
    [counts]
  );

  const activeBuffCount = useMemo(() => {
    let n = 0;
    if (buffs.capExtendUntilMs != null && buffs.capExtendUntilMs > now) n += 1;
    if (buffs.boostUntilMs != null && buffs.boostUntilMs > now) n += 1;
    if (buffs.timePactUntilMs != null && buffs.timePactUntilMs > now) n += 1;
    if (buffs.wagePenaltyUntilMs != null && buffs.wagePenaltyUntilMs > now) {
      n += 1;
    }
    return n;
  }, [
    buffs.boostUntilMs,
    buffs.capExtendUntilMs,
    buffs.timePactUntilMs,
    buffs.wagePenaltyUntilMs,
    now,
  ]);

  function isBuffActive(id: InventoryItemId): boolean {
    if (id === "dividend_cap_extend") {
      return buffs.capExtendUntilMs != null && buffs.capExtendUntilMs > now;
    }
    if (id === "dividend_boost") {
      return buffs.boostUntilMs != null && buffs.boostUntilMs > now;
    }
    if (id === "time_pact") {
      return buffs.timePactUntilMs != null && buffs.timePactUntilMs > now;
    }
    return false;
  }

  function isUsable(id: InventoryItemId): boolean {
    return (
      id === "dividend_cap_extend" ||
      id === "dividend_boost" ||
      id === "future_eye" ||
      id === "time_pact"
    );
  }

  function useHint(id: InventoryItemId): string | null {
    if (id === "loss_insurance_30" || id === "abyss_stake_90") {
      return t("homeInventorySnatchOnly");
    }
    return null;
  }

  function closeAll() {
    setDetailId(null);
    setOpen(false);
  }

  return (
    <section className="mt-3">
      <button
        type="button"
        aria-label={t("homeInventoryOpen")}
        aria-expanded={open}
        onClick={() => {
          unlockGameAudio();
          playGameSfx("uiSoft");
          setOpen(true);
        }}
        className="flex min-h-11 w-full items-center gap-3 border border-[color:var(--line)] bg-[color:var(--surface)] px-3 py-2.5 text-left transition active:scale-[0.99]"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-[color:var(--ink)]">
            {t("homeInventoryTitle")}
          </span>
          <span className="mt-0.5 block text-[11px] text-[color:var(--ink)]/80">
            {t("homeInventoryEntryHint", { count: totalOwned })}
            {activeBuffCount > 0 ? (
              <span className="ml-2 font-semibold text-[color:var(--accent)]">
                {t("homeInventoryBuffActive", { n: activeBuffCount })}
              </span>
            ) : null}
          </span>
        </span>
        <span className="shrink-0 font-mono text-[12px] tabular-nums text-[color:var(--accent)]">
          ×{totalOwned}
        </span>
        <span
          aria-hidden
          className="shrink-0 text-[16px] leading-none text-[color:var(--ink)]/70"
        >
          ›
        </span>
      </button>

      {flash && !open ? (
        <p className="mt-1.5 text-center text-[12px] font-semibold text-[color:var(--gain)]">
          {flash}
        </p>
      ) : null}

      <AnimatePresence>
        {open ? (
          <motion.div
            key="inv-sheet"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-end justify-center"
            role="dialog"
            aria-modal="true"
            aria-label={t("homeInventoryTitle")}
          >
            <button
              type="button"
              aria-label={t("homeInventoryClose")}
              className="absolute inset-0 bg-black/70"
              onClick={closeAll}
            />
            <motion.div
              initial={{ y: 28, opacity: 0.92 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 20, opacity: 0 }}
              transition={springSoft}
              className="relative z-[1] flex max-h-[min(68dvh,560px)] w-full max-w-[390px] flex-col border-t border-[color:var(--accent)]/35 bg-[color:var(--surface-strong)] shadow-[0_-16px_48px_rgba(0,0,0,0.55)]"
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[color:var(--line)] px-4 pb-3 pt-4">
                <div className="min-w-0">
                  <p className="font-display text-2xl tracking-[0.06em] text-[color:var(--ink)]">
                    {t("homeInventoryTitle")}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[color:var(--ink)]/80">
                    {t("homeInventoryTapHint")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeAll}
                  className="min-h-10 shrink-0 border border-[color:var(--line)] px-3 text-sm font-semibold text-[color:var(--ink)]"
                >
                  {t("homeInventoryClose")}
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                <ul className="grid grid-cols-3 gap-2.5">
                  {INVENTORY_CATALOG.map((item) => {
                    const count =
                      counts[item.id] ?? getInventoryCount(item.id);
                    const active = isBuffActive(item.id);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            unlockGameAudio();
                            playGameSfx("uiSoft");
                            setDetailId(item.id);
                          }}
                          className="flex w-full flex-col items-center gap-1.5 border border-[color:var(--line)] bg-[color:var(--surface)] px-1.5 py-2.5 text-center transition active:scale-[0.97] active:border-[color:var(--accent)]"
                        >
                          <span className="relative">
                            <ItemIcon id={item.id} active={active} />
                            <span className="absolute -right-1.5 -top-1.5 min-w-[1.25rem] border border-[color:var(--accent)] bg-[color:var(--surface-strong)] px-1 font-mono text-[10px] font-bold tabular-nums text-[color:var(--accent)]">
                              ×{count}
                            </span>
                          </span>
                          <span className="line-clamp-2 min-h-[2.1em] text-[11px] font-semibold leading-tight text-[color:var(--ink)]">
                            {t(SHORT_NAME[item.id])}
                          </span>
                          {active ? (
                            <span className="text-[9px] font-bold tracking-wide text-[color:var(--gain)]">
                              {t("homeInventoryActive")}
                            </span>
                          ) : (
                            <span className="h-[1em]" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {onAdGrant ? (
                  <div className="mt-4 border border-dashed border-cyan-400/40 bg-cyan-400/5 px-3 py-2.5">
                    <p className="text-[11px] text-[color:var(--ink)]/80">
                      {t("itemAdGrantHint")}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        unlockGameAudio();
                        playGameSfx("loginReward");
                        onAdGrant();
                      }}
                      className="btn-primary mt-2 min-h-11 w-full text-[13px] font-bold"
                    >
                      {t("itemAdGrant")}
                    </button>
                  </div>
                ) : null}

                {flash ? (
                  <p className="mt-3 text-center text-[12px] font-semibold text-[color:var(--gain)]">
                    {flash}
                  </p>
                ) : null}
              </div>
            </motion.div>

            <AnimatePresence>
              {detailId ? (
                <motion.div
                  key="inv-detail"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 z-[2] flex items-center justify-center px-5"
                  role="dialog"
                  aria-modal="true"
                  aria-label={t(FULL_NAME[detailId])}
                >
                  <button
                    type="button"
                    aria-label={t("homeInventoryClose")}
                    className="absolute inset-0 bg-black/55"
                    onClick={() => setDetailId(null)}
                  />
                  <motion.div
                    {...stampIn}
                    transition={springSoft}
                    className="relative z-[1] w-full max-w-[300px] border border-[color:var(--accent)]/50 bg-[color:var(--surface-strong)] px-4 py-4 shadow-[0_12px_40px_rgba(0,0,0,0.5)]"
                  >
                    <div className="flex items-start gap-3">
                      <ItemIcon
                        id={detailId}
                        active={isBuffActive(detailId)}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-bold text-[color:var(--ink)]">
                          {t(FULL_NAME[detailId])}
                        </p>
                        <p className="mt-0.5 font-mono text-[12px] text-[color:var(--accent)]">
                          ×
                          {counts[detailId] ??
                            getInventoryCount(detailId)}
                          {isBuffActive(detailId) ? (
                            <span className="ml-2 font-bold text-[color:var(--gain)]">
                              {t("homeInventoryActive")}
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                    <p className="mt-3 text-[13px] leading-relaxed text-[color:var(--ink)]">
                      {t(BLURB[detailId])}
                    </p>
                    <div className="mt-4 flex gap-2">
                      {isUsable(detailId) ? (
                        <button
                          type="button"
                          disabled={
                            (counts[detailId] ??
                              getInventoryCount(detailId)) < 1 ||
                            (detailId === "time_pact" &&
                              isBuffActive("time_pact"))
                          }
                          onClick={() => {
                            onUse(detailId);
                            unlockGameAudio();
                            playGameSfx("bestSave");
                          }}
                          className="btn-primary min-h-11 flex-1 text-[13px] font-bold disabled:opacity-40"
                        >
                          {(counts[detailId] ??
                            getInventoryCount(detailId)) < 1
                            ? t("homeInventoryEmpty")
                            : t("homeInventoryUse")}
                        </button>
                      ) : (
                        <p className="flex min-h-11 flex-1 items-center justify-center border border-[color:var(--line)] px-2 text-center text-[12px] font-semibold text-[color:var(--ink)]">
                          {useHint(detailId) ?? t("homeInventorySnatchOnly")}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailId(null)}
                        className="min-h-11 shrink-0 border border-[color:var(--line)] px-3 text-[13px] font-semibold text-[color:var(--ink)]"
                      >
                        {t("homeInventoryClose")}
                      </button>
                    </div>
                  </motion.div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}

export default HomeInventoryPanel;
