/**
 * Game-style banned display-name filter (JA + EN).
 * Matched against a normalized form (lowercase, collapsed whitespace,
 * zero-width and controls stripped, common leetspeak to letters).
 */

/** Exact-token bans (after normalize + space-split). */
const BANNED_EXACT: readonly string[] = [
  // —— Admin / staff spoof ——
  "admin",
  "administrator",
  "mod",
  "moderator",
  "gm",
  "gamemaster",
  "game master",
  "official",
  "support",
  "staff",
  "system",
  "root",
  "owner",
  "dev",
  "developer",
  "null",
  "undefined",
  "timeleak",
  "time leak",
  "運営",
  "管理人",
  "管理者",
  "公式",
  "サポート",
  "スタッフ",
  "システム",
  "開発",
  "開発者",
  "マスター",
  "ゲームマスター",
  "運営者",
  "公式アカウント",

  // —— Hate / slurs (EN) ——
  "nigger",
  "nigga",
  "faggot",
  "fag",
  "retard",
  "retarded",
  "kike",
  "spic",
  "chink",
  "gook",
  "tranny",
  "shemale",
  "rape",
  "rapist",
  "pedo",
  "pedophile",
  "paedophile",
  "nazi",
  "hitler",
  "kkk",

  // —— Sexual (EN) ——
  "porn",
  "porno",
  "xxx",
  "sex",
  "sexy",
  "fuck",
  "fucker",
  "fucking",
  "shit",
  "bitch",
  "asshole",
  "cunt",
  "dick",
  "cock",
  "pussy",
  "whore",
  "slut",
  "cum",
  "jizz",
  "hentai",
  "loli",
  "lolita",
  "shotacon",
  "shota",

  // —— Hate / abuse (JA) ——
  "きちがい",
  "基地外",
  "キチガイ",
  "かす",
  "カス",
  "しね",
  "死ね",
  "ころす",
  "殺す",
  "ばかやろう",
  "馬鹿野郎",
  "あほ",
  "クソ",
  "くそ",
  "うんこ",
  "うんち",

  // —— Sexual (JA) ——
  "ちんこ",
  "ちんぽ",
  "まんこ",
  "おっぱい",
  "せっくす",
  "セックス",
  "えっち",
  "エロ",
  "ろり",
  "ロリ",
  "しょた",
  "ショタ",
  "へんたい",
  "変態",
  "やりまん",
  "やりちん",
  "援助交際",
  "えんこう",
];

/** Substring bans — catch embedded / compacted forms. */
const BANNED_SUBSTR: readonly string[] = [
  "nigger",
  "nigga",
  "faggot",
  "retard",
  "pedophil",
  "paedophil",
  "hitler",
  "nazi",
  "rape",
  "fuck",
  "cunt",
  "porn",
  "hentai",
  "loli",
  "shota",
  "admin",
  "moderator",
  "gamemaster",
  "timeleak",
  "きちがい",
  "基地外",
  "キチガイ",
  "死ね",
  "殺す",
  "ちんこ",
  "ちんぽ",
  "まんこ",
  "セックス",
  "へんたい",
  "ロリ",
  "ろり",
  "ショタ",
  "しょた",
  "運営",
  "管理人",
  "管理者",
  "公式",
];

/** Collapse leetspeak / lookalikes used to dodge filters. */
function foldLeetspeak(s: string): string {
  return s
    .replace(/[０-９]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30)
    )
    .replace(/[Ａ-Ｚａ-ｚ]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0xff21 + 0x41)
    )
    .replace(/[@Ａ]/gi, "a")
    .replace(/[4４]/g, "a")
    .replace(/[8８]/g, "b")
    .replace(/[3３]/g, "e")
    .replace(/[1１|！!]/g, "i")
    .replace(/[0０]/g, "o")
    .replace(/[5５$＄]/g, "s")
    .replace(/[7７]/g, "t")
    .replace(/[¥￥]/g, "y");
}

/**
 * Normalize for ban checks: strip ZWJ/controls, collapse space, lower, leet.
 * Display storage still uses {@link normalizeDisplayName} separately.
 */
export function normalizeForBanCheck(raw: string): string {
  return foldLeetspeak(
    raw
      .normalize("NFKC")
      .replace(/[\u200B-\u200D\uFEFF\u00AD\u2060]/g, "")
      .replace(/[\u0000-\u001F\u007F]/g, "")
      .replace(/[_\-・･．.。]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
  );
}

/** Compact form with all spaces removed (catches `a d m i n`). */
function compact(s: string): string {
  return s.replace(/\s+/g, "");
}

export function isBannedDisplayName(raw: string): boolean {
  const norm = normalizeForBanCheck(raw);
  if (!norm) return false;

  const tokens = norm.split(" ").filter(Boolean);
  for (const t of tokens) {
    if (BANNED_EXACT.includes(t)) return true;
  }
  // Whole-string exact (multi-word bans like "game master")
  if (BANNED_EXACT.includes(norm)) return true;

  const hay = compact(norm);
  for (const sub of BANNED_SUBSTR) {
    if (hay.includes(compact(normalizeForBanCheck(sub)))) return true;
  }

  // Whitespace-only / invisible-only after strip
  if (hay.length === 0) return true;

  return false;
}
