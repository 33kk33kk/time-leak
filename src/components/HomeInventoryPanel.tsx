"use client";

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

export function HomeInventoryPanel({
  counts,
  buffs,
  onUse,
  flash,
}: HomeInventoryPanelProps) {
  const { t } = useI18n();
  const now = Date.now();

  return (
    <section className="mt-4">
      <p className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--ink)]">
        {t("homeInventoryTitle")}
      </p>
      <ul className="mt-1.5 space-y-1.5">
        {INVENTORY_CATALOG.map((item) => {
          const count = counts[item.id] ?? getInventoryCount(item.id);
          const usable =
            item.id === "dividend_cap_extend" || item.id === "dividend_boost";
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
                <p className="mt-0.5 text-[11px] leading-snug text-[color:var(--ink)]/85">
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
                  {count < 1 ? t("homeInventoryEmpty") : t("homeInventoryUse")}
                </button>
              ) : (
                <span className="shrink-0 text-[10px] font-semibold text-[color:var(--ink)]/80">
                  Snatch
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {flash ? (
        <p className="mt-1.5 text-center text-[12px] font-semibold text-[color:var(--gain)]">
          {flash}
        </p>
      ) : null}
    </section>
  );
}

export default HomeInventoryPanel;
