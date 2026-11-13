"use client";

import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { springSoft } from "@/lib/motion";
import type { MessageKey } from "@/lib/i18n/messages";

const SECTIONS: { title: MessageKey; body: MessageKey }[] = [
  { title: "snatchHowToSecOverview", body: "snatchHowToBodyOverview" },
  { title: "snatchHowToSecLife", body: "snatchHowToBodyLife" },
  { title: "snatchHowToSecCommit", body: "snatchHowToBodyCommit" },
  { title: "snatchHowToSecReveal", body: "snatchHowToBodyReveal" },
  { title: "snatchHowToSecStake", body: "snatchHowToBodyStake" },
  { title: "snatchHowToSecItems", body: "snatchHowToBodyItems" },
  { title: "snatchHowToSecDeath", body: "snatchHowToBodyDeath" },
  { title: "snatchHowToSecRematch", body: "snatchHowToBodyRematch" },
];

export type SnatchHowToSheetProps = {
  open: boolean;
  onClose: () => void;
};

/** Readable rules / 遊び方 modal — copy grounded in timeSnatchRules + lobby i18n. */
export function SnatchHowToSheet({ open, onClose }: SnatchHowToSheetProps) {
  const { t } = useI18n();
  if (!open) return null;

  return (
    <motion.div
      key="snatch-howto"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[80] flex items-center justify-center px-4"
      role="dialog"
      aria-modal="true"
      aria-label={t("snatchHowToTitle")}
    >
      <button
        type="button"
        aria-label={t("snatchHowToClose")}
        className="absolute inset-0 bg-black/75"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0.92, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10 }}
        transition={springSoft}
        className="relative z-[1] flex max-h-[min(78vh,36rem)] w-full max-w-[340px] flex-col border border-[color:var(--accent)]/45 bg-[color:var(--surface-strong)] shadow-[0_20px_56px_rgba(0,0,0,0.6)]"
      >
        <header className="shrink-0 border-b border-[color:var(--line)] px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[color:var(--accent)]">
            TIME SNATCH
          </p>
          <h2 className="mt-0.5 font-display text-xl tracking-[0.06em] text-[color:var(--ink)]">
            {t("snatchHowToTitle")}
          </h2>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          <p className="text-[13px] leading-relaxed text-[color:var(--ink)]">
            {t("snatchHowToLead")}
          </p>
          <ol className="mt-4 flex flex-col gap-4">
            {SECTIONS.map((sec, i) => (
              <li key={sec.title}>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[color:var(--accent)]">
                  <span className="mr-1.5 tabular-nums text-[color:var(--haze)]">
                    {i + 1}.
                  </span>
                  {t(sec.title)}
                </p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[color:var(--ink)]">
                  {t(sec.body)}
                </p>
              </li>
            ))}
          </ol>
        </div>

        <footer className="shrink-0 border-t border-[color:var(--line)] p-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 w-full bg-[color:var(--accent)] text-sm font-bold text-[color:var(--death-ink)]"
          >
            {t("snatchHowToClose")}
          </button>
        </footer>
      </motion.div>
    </motion.div>
  );
}

export default SnatchHowToSheet;
