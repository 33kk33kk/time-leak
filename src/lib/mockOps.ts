/**
 * Local mocks for remaining product gaps (no realtime servers).
 * Account / cloud slot, IAP receipts, friends, mail, ranked season,
 * weekly pass, events, push permission, widget snapshot, ad mediation.
 */

import {
  applyLocalBackup,
  exportLocalBackup,
  type LocalBackupFile,
} from "@/lib/localBackup";
import { grantInventoryItem } from "@/lib/inventory";
import { readConsent } from "@/lib/haptics";
import { readSnatchRating } from "@/lib/snatchRating";
import { dailyQuestDoneCount, readDailyQuests } from "@/lib/dailyQuests";
import { playerFactionId, ensureTerritoryState, getTerritoryPlayerId } from "@/lib/territory";

export const MOCK_OPS_KEY = "time-leak.mockOps.v1";
export const CLOUD_SLOT_PREFIX = "time-leak.cloudSlot.";
export const MOCK_OPS_EVENT = "time-leak:mock-ops";

export type AccountProvider = "guest" | "email" | "apple" | "google";

export type MockAccount = {
  provider: AccountProvider;
  id: string;
  label: string;
};

export type IapSku = "iap_revive" | "iap_pass" | "iap_cloud";

export type IapReceipt = {
  id: string;
  sku: IapSku;
  atMs: number;
};

export type MockFriend = {
  id: string;
  name: string;
  lastWhisper: string;
};

export type MockMail = {
  id: string;
  titleKey: "opsMailComebackTitle" | "opsMailSeasonTitle" | "opsMailDropTitle";
  bodyKey: "opsMailComebackBody" | "opsMailSeasonBody" | "opsMailDropBody";
  atMs: number;
  read: boolean;
  rewardT: number;
  claimed: boolean;
};

export type PushPerm = "unset" | "granted" | "denied";

export type MockOpsState = {
  account: MockAccount;
  cloudAt: string | null;
  receipts: IapReceipt[];
  push: PushPerm;
  friends: MockFriend[];
  clanChat: { from: string; body: string; atMs: number }[];
  mail: MockMail[];
  seasonId: string;
  seasonClaimed: boolean;
  passWeek: string;
  passClaimed: number[];
  eventWeek: string;
  eventDropClaimed: boolean;
  lastSeenMs: number;
  adLastNetwork: "mock-a" | "mock-b" | null;
};

const GUEST: MockAccount = {
  provider: "guest",
  id: "guest-local",
  label: "ゲスト",
};

const SEED_FRIENDS: MockFriend[] = [
  { id: "fr-kage", name: "影野", lastWhisper: "次の一戦、待ってる。" },
  { id: "fr-setsu", name: "刹那", lastWhisper: "レート上がったな。" },
  { id: "fr-zero", name: "零士", lastWhisper: "地図の西、空いてる。" },
];

export const IAP_CATALOG: {
  sku: IapSku;
  yen: number;
  lifeT: number;
}[] = [
  { sku: "iap_revive", yen: 120, lifeT: 4 * 3600 },
  { sku: "iap_pass", yen: 480, lifeT: 0 },
  { sku: "iap_cloud", yen: 0, lifeT: 0 },
];

export const PASS_NODES = [2, 4, 6, 8] as const;

function weekKey(ms = Date.now()): string {
  const d = new Date(ms);
  const onejan = new Date(d.getFullYear(), 0, 1);
  const week = Math.ceil(
    ((d.getTime() - onejan.getTime()) / 86400000 + onejan.getDay() + 1) / 7
  );
  return `${d.getFullYear()}-W${String(week).padStart(2, "0")}`;
}

function emit(): void {
  try {
    window.dispatchEvent(new Event(MOCK_OPS_EVENT));
  } catch {
    /* */
  }
}

function empty(): MockOpsState {
  return {
    account: { ...GUEST },
    cloudAt: null,
    receipts: [],
    push: "unset",
    friends: SEED_FRIENDS.map((f) => ({ ...f })),
    clanChat: [
      {
        from: "本部",
        body: "ローカル試遊。チャットは端末に残る。",
        atMs: Date.now() - 3600_000,
      },
    ],
    mail: [],
    seasonId: weekKey(),
    seasonClaimed: false,
    passWeek: weekKey(),
    passClaimed: [],
    eventWeek: weekKey(),
    eventDropClaimed: false,
    lastSeenMs: Date.now(),
    adLastNetwork: null,
  };
}

function read(): MockOpsState {
  if (typeof window === "undefined") return empty();
  try {
    const raw = window.localStorage.getItem(MOCK_OPS_KEY);
    const base = empty();
    if (!raw) return base;
    const o = JSON.parse(raw) as Partial<MockOpsState>;
    const week = weekKey();
    return {
      ...base,
      ...o,
      account: o.account ?? base.account,
      receipts: Array.isArray(o.receipts) ? o.receipts : [],
      friends:
        Array.isArray(o.friends) && o.friends.length > 0
          ? o.friends
          : base.friends,
      clanChat: Array.isArray(o.clanChat) ? o.clanChat : base.clanChat,
      mail: Array.isArray(o.mail) ? o.mail : [],
      seasonId: o.seasonId === week ? o.seasonId : week,
      seasonClaimed: o.seasonId === week ? Boolean(o.seasonClaimed) : false,
      passWeek: o.passWeek === week ? o.passWeek : week,
      passClaimed: o.passWeek === week ? o.passClaimed ?? [] : [],
      eventWeek: o.eventWeek === week ? o.eventWeek : week,
      eventDropClaimed:
        o.eventWeek === week ? Boolean(o.eventDropClaimed) : false,
    };
  } catch {
    return empty();
  }
}

function write(next: MockOpsState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MOCK_OPS_KEY, JSON.stringify(next));
  } catch {
    /* */
  }
  emit();
}

export function readMockOps(): MockOpsState {
  return read();
}

export function signInMock(provider: Exclude<AccountProvider, "guest">): MockAccount {
  const labels: Record<typeof provider, string> = {
    email: "mail@local.demo",
    apple: "Apple（デモ）",
    google: "Google（デモ）",
  };
  const account: MockAccount = {
    provider,
    id: `${provider}-${Math.abs(hash(labels[provider]))}`,
    label: labels[provider],
  };
  write({ ...read(), account });
  return account;
}

export function signOutMock(): void {
  write({ ...read(), account: { ...GUEST } });
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

export type CloudResult = "ok" | "need-account" | "empty" | "fail";

/** Device → account slot. Guest cannot migrate. Same provider restores on another sign-in. */
export function cloudSaveMock(): CloudResult {
  const st = read();
  if (typeof window === "undefined") return "fail";
  if (st.account.provider === "guest") return "need-account";
  try {
    const file = exportLocalBackup();
    window.localStorage.setItem(
      CLOUD_SLOT_PREFIX + st.account.id,
      JSON.stringify(file)
    );
    write({ ...st, cloudAt: new Date().toISOString() });
    return "ok";
  } catch {
    return "fail";
  }
}

/** Account slot → this device. */
export function cloudLoadMock(): CloudResult {
  if (typeof window === "undefined") return "fail";
  const st = read();
  if (st.account.provider === "guest") return "need-account";
  try {
    const raw = window.localStorage.getItem(CLOUD_SLOT_PREFIX + st.account.id);
    if (!raw) return "empty";
    const file = JSON.parse(raw) as LocalBackupFile;
    applyLocalBackup(file);
    return "ok";
  } catch {
    return "fail";
  }
}

export function buyIapMock(sku: IapSku): IapReceipt | "need-age" {
  if (!readConsent().age13) return "need-age";
  const st = read();
  const rec: IapReceipt = {
    id: `rcpt-${sku}-${Date.now()}`,
    sku,
    atMs: Date.now(),
  };
  applyIap(sku);
  write({ ...read(), receipts: [rec, ...st.receipts].slice(0, 40) });
  return rec;
}

function applyIap(sku: IapSku): void {
  if (sku === "iap_pass") {
    const st = read();
    write({ ...st, passClaimed: [0, 1, 2, 3] });
    grantInventoryItem("dividend_boost", 1);
  }
  if (sku === "iap_revive") {
    grantInventoryItem("loss_insurance_30", 1);
  }
}

export function restoreIapMock(): number {
  const st = read();
  const seen = new Set<IapSku>();
  for (const r of st.receipts) {
    if (seen.has(r.sku)) continue;
    seen.add(r.sku);
    applyIap(r.sku);
  }
  return seen.size;
}

export function setPushMock(perm: PushPerm): void {
  write({ ...read(), push: perm });
}

export function sendWhisper(friendId: string, body: string): void {
  const st = read();
  const text = body.trim().slice(0, 80);
  if (!text) return;
  write({
    ...st,
    friends: st.friends.map((f) =>
      f.id === friendId ? { ...f, lastWhisper: text } : f
    ),
  });
}

export function sendClanLine(body: string, from = "自分"): void {
  const text = body.trim().slice(0, 80);
  if (!text) return;
  const st = read();
  write({
    ...st,
    clanChat: [...st.clanChat, { from, body: text, atMs: Date.now() }].slice(
      -20
    ),
  });
}

export function clanName(): string {
  if (typeof window === "undefined") return "";
  const terr = ensureTerritoryState();
  const fid = playerFactionId(terr, getTerritoryPlayerId());
  return fid ? terr.factions[fid]?.name ?? "" : "";
}

export type HeatLine = { id: string; you: string; opp: string; score: string };

export function mockHeatFeed(): HeatLine[] {
  const hour = new Date().getHours();
  const names = ["影野", "刹那", "零士", "紅蓮", "夜叉", "蒼月"];
  return [0, 1, 2, 3].map((i) => {
    const a = names[(hour + i) % names.length]!;
    const b = names[(hour + i + 2) % names.length]!;
    return {
      id: `heat-${hour}-${i}`,
      you: a,
      opp: b,
      score: `${2 + (i % 2)}–${i % 2}`,
    };
  });
}

export function passXp(): number {
  return dailyQuestDoneCount(readDailyQuests());
}

export function claimPassNode(index: number): number {
  const st = read();
  const need = PASS_NODES[index];
  if (need == null || st.passClaimed.includes(index)) return 0;
  if (passXp() < need) return 0;
  const rewardT = 300 * (index + 1);
  write({ ...st, passClaimed: [...st.passClaimed, index] });
  return rewardT;
}

export function rankedSeasonRewardT(): number {
  const rating = readSnatchRating().rating;
  if (rating < 1050) return 0;
  const st = read();
  if (st.seasonClaimed) return 0;
  write({ ...st, seasonClaimed: true });
  return 20 * 60;
}

export function isWeekendHeat(): boolean {
  const d = new Date().getDay();
  return d === 0 || d === 6;
}

export function claimEventDrop(): boolean {
  const st = read();
  if (st.eventDropClaimed) return false;
  grantInventoryItem("loss_insurance_30", 1);
  write({ ...st, eventDropClaimed: true });
  return true;
}

export function takeComebackMail(gapMs: number): MockMail | null {
  if (gapMs < 24 * 3600_000) {
    write({ ...read(), lastSeenMs: Date.now() });
    return null;
  }
  const st = read();
  const mail: MockMail = {
    id: `mail-cb-${Date.now()}`,
    titleKey: "opsMailComebackTitle",
    bodyKey: "opsMailComebackBody",
    atMs: Date.now(),
    read: false,
    rewardT: 15 * 60,
    claimed: false,
  };
  write({
    ...st,
    mail: [mail, ...st.mail].slice(0, 12),
    lastSeenMs: Date.now(),
  });
  return mail;
}

export function claimMail(id: string): number {
  const st = read();
  const row = st.mail.find((m) => m.id === id);
  if (!row || row.claimed) return 0;
  write({
    ...st,
    mail: st.mail.map((m) =>
      m.id === id ? { ...m, claimed: true, read: true } : m
    ),
  });
  return row.rewardT;
}

export function unreadMailCount(): number {
  return read().mail.filter((m) => !m.read).length;
}

export function markMailRead(id: string): void {
  const st = read();
  write({
    ...st,
    mail: st.mail.map((m) => (m.id === id ? { ...m, read: true } : m)),
  });
}

export function logAdNetwork(network: "mock-a" | "mock-b"): void {
  write({ ...read(), adLastNetwork: network });
}

export function widgetLifeLabel(remainingTimeT: number): string {
  const h = Math.floor(remainingTimeT / 3600);
  const m = Math.floor((remainingTimeT % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}`;
}
