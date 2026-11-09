"use client";

import { InvestPanel } from "@/components/InvestPanel";
import { useI18n } from "@/components/I18nProvider";

export default function InvestPage() {
  const { t } = useI18n();

  return (
    <div className="relative px-3 pb-4 pt-3 sm:px-4">
      <div className="relative mb-3 flex items-end justify-between gap-2">
        <div>
          <p className="eyebrow">{t("investMarket")}</p>
          <p className="font-display text-4xl tracking-[0.05em] text-[color:var(--ink)]">
            {t("investTitle")}
          </p>
        </div>
        <p className="max-w-[9.5rem] truncate text-right font-prestige text-[11px] leading-snug text-[color:var(--muted)]">
          {t("investHeadline")}
        </p>
      </div>

      <InvestPanel />
    </div>
  );
}
