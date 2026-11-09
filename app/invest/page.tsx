"use client";

import { InvestPanel } from "@/components/InvestPanel";
import { useI18n } from "@/components/I18nProvider";

export default function InvestPage() {
  const { t } = useI18n();

  return (
    <div className="px-3 pb-4 pt-3 sm:px-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="font-display text-3xl tracking-[0.04em] text-[color:var(--ink)]">
          {t("investTitle")}
        </p>
        <p className="truncate text-xs text-[color:var(--muted)]">
          {t("investHeadline")}
        </p>
      </div>

      <InvestPanel />
    </div>
  );
}
