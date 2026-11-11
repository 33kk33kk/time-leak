"use client";

import { useMemo, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import {
  INVENTORY_CATALOG,
  getInventoryCount,
  type InventoryItemId,
  type ActiveBuffs,
} from "@/lib/inventory";
import type { MessageKey } from "@/lib/i18n/messages";

export type HomeInventoryPanelProps = {
  counts: Record<InventoryItemId, number>;
  buffs: ActiveBuffs;
  onUse: (id: InventoryItemId) => void;
  flash: string | null;
};

/**
 * Single Home entry (like Settings): tap opens an items sheet.
 * Avoids multiple always-visible item blocks on the Home scroll.
 */
export function HomeInventoryPanel({
  counts,
  buffs,
  onUse,
  flash,
}: HomeInventoryPanelProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const now = Date.now();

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
    return n;
  }, [buffs.boostUntilMs, buffs.capExtendUntilMs, now]);

  return (
    <section className="mt-3">
      <button
        type="button"
        aria-label={t("homeInventoryOpen")}
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex min-h-11 w-full items-center gap-3 border border-[color:var(--line)] bg-[color:var(--surface)] px-3 py-2.5 text-left transition active:scale-[0.99]"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-[color:var(--ink)]">
            {t("homeInventoryTitle")}
          </span>
          <span className="mt-0.5 block text-[11px] text-[color:var(--ink)]/75">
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
          className="shrink-0 text-[16px] leading-none text-[color:var(--ink)]/55"
        >
          ›
        </span>
      </button>

      {flash && !open ? (
        <p className="mt-1.5 text-center text-[12px] font-semibold text-[color:var(--gain)]">
          {flash}
        </p>
      ) : null}

      {open ? (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={t("homeInventoryTitle")}
        >
          <button
            type="button"
            aria-label={t("homeInventoryClose")}
            className="absolute inset-0 bg-black/65"
            onClick={() => setOpen(false)}
          />
          <div className="relative z-[1] max-h-[78dvh] w-full max-w-[390px] overflow-y-auto border-t border-[color:var(--line)] bg-[color:var(--surface-strong)] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-12px_40px_rgba(0,0,0,0.55)]">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="font-display text-2xl tracking-[0.06em] text-[color:var(--ink)]">
                {t("homeInventoryTitle")}
              </p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="min-h-10 border border-[color:var(--line)] px-3 text-sm font-semibold text-[color:var(--ink)]"
              >
                {t("homeInventoryClose")}
              </button>
            </div>
            <p className="text-xs text-[color:var(--ink)]/75">
              {t("homeInventorySheetHint")}
            </p>

            <ul className="mt-3 space-y-1.5">
              {INVENTORY_CATALOG.map((item) => {
                const count = counts[item.id] ?? getInventoryCount(item.id);
                const usable =
                  item.id === "dividend_cap_extend" ||
                  item.id === "dividend_boost";
                const buffNote =
                  item.id === "dividend_cap_extend" &&
                  buffs.capExtendUntilMs != null &&
                  buffs.capExtendUntilMs > now
                    ? "ON"
                    : item.id === "dividend_boost" &&
                        buffs.boostUntilMs != null &&
                        buffs.boostUntilMs > now
                      ? "ON"
                      : null;
                return (
                  <li
                    key={item.id}
                    className="flex items-center gap-2 border border-[color:var(--line)] bg-[color:var(--surface)] px-2.5 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-[color:var(--ink)]">
                        {t(item.nameKey as MessageKey)}
                        <span className="ml-2 font-mono text-[11px] text-[color:var(--accent)]">
                          ×{count}
                        </span>
                        {buffNote ? (
                          <span className="ml-2 text-[10px] font-bold text-[color:var(--gain)]">
                            {buffNote}
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-[color:var(--ink)]/80">
                        {t(item.blurbKey as MessageKey)}
                      </p>
                    </div>
                    {usable ? (
                      <button
                        type="button"
                        disabled={count < 1}
                        onClick={() => onUse(item.id)}
                        className="shrink-0 min-h-9 border border-[color:var(--accent)] bg-[color:var(--accent)] px-2.5 text-[11px] font-bold text-[color:var(--death-ink)] disabled:opacity-40"
                      >
                        {count < 1
                          ? t("homeInventoryEmpty")
                          : t("homeInventoryUse")}
                      </button>
                    ) : (
                      <span className="shrink-0 text-[10px] font-semibold text-[color:var(--ink)]/70">
                        Snatch
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>

            {flash ? (
              <p className="mt-2 text-center text-[12px] font-semibold text-[color:var(--gain)]">
                {flash}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default HomeInventoryPanel;
