"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import {
  IAP_CATALOG,
  MOCK_OPS_EVENT,
  buyIapMock,
  cloudLoadMock,
  cloudSaveMock,
  readMockOps,
  restoreIapMock,
  setPushMock,
  signInMock,
  signOutMock,
  widgetLifeLabel,
  type AccountProvider,
  type IapSku,
} from "@/lib/mockOps";
import { listReports } from "@/lib/moderation";
import { haptic } from "@/lib/haptics";

const PROVIDERS: Exclude<AccountProvider, "guest">[] = [
  "email",
  "apple",
  "google",
];

function OpsFold({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="tl-card overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
      >
        <span className="eyebrow">{title}</span>
        <span className="text-[12px] font-semibold text-[color:var(--accent)]">
          {open ? "−" : "+"}
        </span>
      </button>
      {open ? (
        <div className="border-t border-[color:var(--line)] px-3 py-3">
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function SettingsOpsBlock() {
  const { t, locale } = useI18n();
  const life = useLife();
  const [ops, setOps] = useState(readMockOps);
  const [reports, setReports] = useState(listReports);
  const [flash, setFlash] = useState<string | null>(null);
  const [doc, setDoc] = useState<"tos" | "privacy" | "age" | "store" | null>(
    null
  );
  const [shopOpen, setShopOpen] = useState(false);
  const [deviceOpen, setDeviceOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [reportsOpen, setReportsOpen] = useState(false);

  useEffect(() => {
    const sync = () => {
      setOps(readMockOps());
      setReports(listReports());
    };
    window.addEventListener(MOCK_OPS_EVENT, sync);
    return () => window.removeEventListener(MOCK_OPS_EVENT, sync);
  }, []);

  function note(msg: string) {
    setFlash(msg);
    window.setTimeout(() => setFlash(null), 2200);
  }

  return (
    <>
      <div className="tl-card px-3 py-3">
        <p className="eyebrow">{t("opsAccountTitle")}</p>
        <p className="mt-1.5 text-[12px] leading-relaxed text-[color:var(--ink)]/80">
          {t("opsAccountHint")}
        </p>
        <p className="mt-1 font-mono text-[12px] text-[color:var(--accent)]">
          {ops.account.label}
        </p>
        <div className="mt-2 grid grid-cols-3 gap-1">
          {PROVIDERS.map((p) => (
            <button
              key={p}
              type="button"
              className="btn-steel min-h-10 text-[11px]"
              onClick={() => {
                signInMock(p);
                setOps(readMockOps());
                note(t("opsAccountIn"));
                haptic(10);
              }}
            >
              {t(
                p === "email"
                  ? "opsAccountEmail"
                  : p === "apple"
                    ? "opsAccountApple"
                    : "opsAccountGoogle"
              )}
            </button>
          ))}
        </div>
        {ops.account.provider !== "guest" ? (
          <button
            type="button"
            className="mt-1.5 min-h-9 w-full text-[12px] font-semibold text-[color:var(--accent)]"
            onClick={() => {
              signOutMock();
              setOps(readMockOps());
            }}
          >
            {t("opsAccountOut")}
          </button>
        ) : null}
        <div className="mt-2 flex gap-1.5">
          <button
            type="button"
            className="btn-steel min-h-10 flex-1 text-[12px]"
            onClick={() => {
              note(
                cloudSaveMock() ? t("opsCloudSaved") : t("opsCloudFail")
              );
              setOps(readMockOps());
            }}
          >
            {t("opsCloudSave")}
          </button>
          <button
            type="button"
            className="btn-primary min-h-10 flex-1 text-[12px]"
            onClick={() => {
              const ok = cloudLoadMock();
              note(ok ? t("opsCloudLoaded") : t("opsCloudEmpty"));
              if (ok) window.setTimeout(() => window.location.reload(), 400);
            }}
          >
            {t("opsCloudLoad")}
          </button>
        </div>
        {ops.cloudAt ? (
          <p className="mt-1 font-mono text-[10px] text-[color:var(--ink)]/55">
            {ops.cloudAt.slice(0, 19)}
          </p>
        ) : null}
      </div>

      <OpsFold
        title={t("opsIapTitle")}
        open={shopOpen}
        onToggle={() => setShopOpen((v) => !v)}
      >
        <p className="text-[12px] text-[color:var(--ink)]/80">
          {t("opsIapHint")}
        </p>
        <ul className="mt-2 space-y-1.5">
          {IAP_CATALOG.map((row) => (
            <li
              key={row.sku}
              className="flex items-center justify-between gap-2"
            >
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold">
                  {t(
                    row.sku === "iap_revive"
                      ? "opsIapRevive"
                      : row.sku === "iap_pass"
                        ? "opsIapPass"
                        : "opsIapCloud"
                  )}
                </span>
                <span className="text-[11px] text-[color:var(--ink)]/70">
                  {row.yen > 0 ? `¥${row.yen}` : t("opsIapFree")}
                  {row.lifeT > 0
                    ? ` · ${formatDurationSeconds(row.lifeT, locale)}`
                    : ""}
                </span>
              </span>
              <button
                type="button"
                className="btn-primary min-h-9 shrink-0 px-3 text-[12px]"
                onClick={() => {
                  buyIapMock(row.sku as IapSku);
                  if (row.lifeT > 0) life.adjustLifeSeconds(row.lifeT);
                  setOps(readMockOps());
                  note(t("opsIapBought"));
                  haptic(12);
                }}
              >
                {t("opsIapBuy")}
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="btn-steel mt-2 min-h-10 w-full text-[12px]"
          onClick={() => {
            const n = restoreIapMock();
            note(t("opsIapRestored", { n }));
            setOps(readMockOps());
          }}
        >
          {t("opsIapRestore")}
        </button>
        {ops.receipts[0] ? (
          <p className="mt-1.5 font-mono text-[10px] text-[color:var(--ink)]/55">
            {t("opsIapLast", { id: ops.receipts[0].id.slice(-8) })}
          </p>
        ) : null}
      </OpsFold>

      <OpsFold
        title={t("opsPushTitle")}
        open={deviceOpen}
        onToggle={() => setDeviceOpen((v) => !v)}
      >
        <p className="text-[12px] text-[color:var(--ink)]/80">
          {t("opsPushHint")}
        </p>
        <div className="tl-seg mt-2 grid-cols-2 text-[12px] font-semibold">
          <button
            type="button"
            data-active={ops.push === "granted" ? "1" : "0"}
            className="tl-seg-item min-h-9"
            onClick={() => {
              setPushMock("granted");
              setOps(readMockOps());
              note(t("opsPushOn"));
            }}
          >
            {t("opsPushAllow")}
          </button>
          <button
            type="button"
            data-active={ops.push === "denied" ? "1" : "0"}
            className="tl-seg-item min-h-9"
            onClick={() => {
              setPushMock("denied");
              setOps(readMockOps());
            }}
          >
            {t("opsPushDeny")}
          </button>
        </div>

        <p className="eyebrow mt-3">{t("opsWidgetTitle")}</p>
        <div className="mt-2 rounded-[var(--radius-sm)] bg-[color:var(--bg-1)] px-3 py-3">
          <p className="text-[10px] font-bold tracking-[0.16em] text-[color:var(--accent)]">
            TIME
          </p>
          <p className="mt-1 font-mono text-2xl tabular-nums text-[color:var(--accent)]">
            {widgetLifeLabel(Math.floor(life.remainingTimeT))}
          </p>
          <p className="mt-0.5 text-[11px] text-[color:var(--ink)]/70">
            {t("homeRemainingLabel")}
          </p>
        </div>
        <p className="mt-1.5 text-[11px] text-[color:var(--ink)]/60">
          {t("opsWidgetHint")}
        </p>
      </OpsFold>

      <OpsFold
        title={t("opsLegalTitle")}
        open={legalOpen}
        onToggle={() => setLegalOpen((v) => !v)}
      >
        {(
          [
            ["tos", "tosTitle"],
            ["privacy", "privacyDocTitle"],
            ["age", "ageDocTitle"],
            ["store", "storeCopyTitle"],
          ] as const
        ).map(([id, key]) => (
          <button
            key={id}
            type="button"
            className="flex min-h-9 w-full items-center justify-between text-left text-[13px] font-semibold text-[color:var(--accent)]"
            onClick={() => setDoc(id)}
          >
            {t(key)}
            <span aria-hidden>→</span>
          </button>
        ))}
        {doc ? (
          <p className="mt-2 whitespace-pre-line text-[12px] leading-relaxed text-[color:var(--ink)]/85">
            {t(
              doc === "tos"
                ? "tosBody"
                : doc === "privacy"
                  ? "privacyDocBody"
                  : doc === "age"
                    ? "ageDocBody"
                    : "storeCopyBody"
            )}
          </p>
        ) : null}
      </OpsFold>

      <OpsFold
        title={t("opsReportsTitle")}
        open={reportsOpen}
        onToggle={() => setReportsOpen((v) => !v)}
      >
        {reports.length === 0 ? (
          <p className="mt-1.5 text-[12px] text-[color:var(--ink)]/70">
            {t("opsReportsEmpty")}
          </p>
        ) : (
          <ul className="mt-1.5 space-y-1">
            {reports.slice(0, 8).map((r, i) => (
              <li
                key={`${r.id}-${r.atMs}-${i}`}
                className="flex justify-between gap-2 text-[12px]"
              >
                <span className="truncate">
                  {r.name} · {t(
                    r.reason === "spam"
                      ? "reportSpam"
                      : r.reason === "abuse"
                        ? "reportAbuse"
                        : r.reason === "cheat"
                          ? "reportCheat"
                          : "reportOther"
                  )}
                </span>
                <span className="shrink-0 text-[color:var(--haze)]">
                  {t("opsReportsQueued")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </OpsFold>

      {ops.adLastNetwork ? (
        <p className="text-center font-mono text-[10px] text-[color:var(--ink)]/50">
          {t("opsAdNet", { net: ops.adLastNetwork })}
        </p>
      ) : null}

      {flash ? (
        <p
          role="status"
          className="text-center text-[12px] font-semibold text-[color:var(--gain)]"
        >
          {flash}
        </p>
      ) : null}
    </>
  );
}
