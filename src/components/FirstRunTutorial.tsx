"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import type { MessageKey } from "@/lib/i18n/messages";
import {
  completeTutorial,
  readTutorial,
  setTutorialStep,
  shouldShowTutorial,
  skipTutorial,
  startTutorial,
} from "@/lib/firstTutorial";
import { emitTabReset, type TabResetId } from "@/lib/tabReset";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";

const STEPS: {
  id: string;
  href: string;
  tab: TabResetId;
  title: MessageKey;
  body: MessageKey;
}[] = [
  {
    id: "what",
    href: "/",
    tab: "home",
    title: "tutWhatTitle",
    body: "tutWhatBody",
  },
  {
    id: "home",
    href: "/",
    tab: "home",
    title: "tutHomeTitle",
    body: "tutHomeBody",
  },
  {
    id: "snatch",
    href: "/snatch",
    tab: "snatch",
    title: "tutSnatchTitle",
    body: "tutSnatchBody",
  },
  {
    id: "invest",
    href: "/invest",
    tab: "invest",
    title: "tutInvestTitle",
    body: "tutInvestBody",
  },
  {
    id: "territory",
    href: "/territory",
    tab: "territory",
    title: "tutTerritoryTitle",
    body: "tutTerritoryBody",
  },
];

function goToStep(router: { push: (href: string) => void }, index: number) {
  const step = STEPS[Math.max(0, Math.min(STEPS.length - 1, index))];
  router.push(step.href);
  emitTabReset(step.tab);
}

export function FirstRunTutorial() {
  const { t } = useI18n();
  const router = useRouter();
  const { pauseLife, resumeLife, lifePaused } = useLife();
  const [show, setShow] = useState(false);
  const [step, setStep] = useState(0);
  const [splash, setSplash] = useState(true);
  const [portalEl, setPortalEl] = useState<Element | null>(null);

  useEffect(() => {
    setPortalEl(document.querySelector(".phone-frame"));
    const sync = () => {
      setSplash(document.documentElement.dataset.splashActive === "1");
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-splash-active"],
    });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (splash) return;
    if (shouldShowTutorial()) return;
    resumeLife();
    setShow(false);
  }, [splash, lifePaused, resumeLife]);

  useEffect(() => {
    if (splash) return;
    if (!shouldShowTutorial()) return;
    const state = readTutorial();
    const nextStep = state.status === "active" ? state.step : 0;
    if (state.status !== "active") startTutorial();
    setStep(nextStep);
    setShow(true);
    goToStep(router, nextStep);
    // splash falling edge only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splash]);

  useLayoutEffect(() => {
    if (!shouldShowTutorial()) return;
    pauseLife();
  }, [pauseLife]);

  useLayoutEffect(() => {
    if (!show) return;
    pauseLife();
  }, [show, pauseLife]);

  useEffect(() => {
    if (show) document.documentElement.dataset.tutorialActive = "1";
    else delete document.documentElement.dataset.tutorialActive;
    return () => {
      delete document.documentElement.dataset.tutorialActive;
    };
  }, [show]);

  function finish(kind: "skip" | "done") {
    unlockGameAudio();
    playGameSfx("uiSoft");
    if (kind === "skip") skipTutorial();
    else completeTutorial();
    resumeLife();
    setShow(false);
    goToStep(router, 0);
  }

  function next() {
    unlockGameAudio();
    playGameSfx("uiSoft");
    if (step >= STEPS.length - 1) {
      finish("done");
      return;
    }
    const n = step + 1;
    setTutorialStep(n);
    setStep(n);
    goToStep(router, n);
  }

  if (!show || splash) return null;

  const current = STEPS[step] ?? STEPS[0];
  const last = step >= STEPS.length - 1;

  const node = (
    <div
      className="pointer-events-auto fixed inset-0 z-[115] flex flex-col justify-end px-3 pb-[calc(var(--app-bottom-nav-h,3.25rem)+0.4rem)] pt-3"
      data-first-tutorial
    >
      <div className="absolute inset-0 bg-black/72" />
      <div className="tl-reward pointer-events-auto relative z-[1] w-full px-3 py-3">
        <div className="flex items-start justify-between gap-2">
          <p className="text-[11px] font-bold tracking-[0.16em] text-[color:var(--accent)]">
            {t("tutEyebrow")}
          </p>
          <button
            type="button"
            onClick={() => finish("skip")}
            className="shrink-0 text-[11px] font-semibold text-[color:var(--ink)]/70 underline-offset-2 hover:underline"
          >
            {t("tutSkip")}
          </button>
        </div>
        <p className="mt-1 font-display text-xl tracking-[0.04em] text-[color:var(--ink)]">
          {t(current.title)}
        </p>
        <p className="mt-1.5 text-[13px] leading-relaxed text-[color:var(--ink)]/85">
          {t(current.body)}
        </p>
        <p className="mt-2 text-[11px] font-semibold text-[color:var(--accent)]">
          {t("tutPaused")}
        </p>
        <div className="mt-3 flex items-center gap-2">
          <p className="font-mono text-[11px] tabular-nums text-[color:var(--ink)]/55">
            {t("tutStep", { n: step + 1, total: STEPS.length })}
          </p>
          <button
            type="button"
            onClick={next}
            className="btn-primary ml-auto min-h-11 min-w-[7.5rem] px-4 text-sm"
          >
            {last ? t("tutDone") : t("tutNext")}
          </button>
        </div>
      </div>
    </div>
  );

  if (!portalEl) return node;
  return createPortal(node, portalEl);
}

export default FirstRunTutorial;
