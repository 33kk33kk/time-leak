/**
 * Cookie-issued session for the shared world (no Supabase Auth).
 * The browser holds an opaque session token, never the player UUID.
 */

import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/world/db";

export const SESSION_COOKIE = "time_leak_sid";
/** Legacy forgeable player-id cookie — always cleared. */
export const PLAYER_COOKIE = "time_leak_pid";

const SESSION_RE = /^[0-9a-f]{64}$/i;

export function isSessionToken(value: string | undefined | null): value is string {
  return Boolean(value && SESSION_RE.test(value));
}

export function issueSessionToken(): string {
  return (
    crypto.randomUUID().replaceAll("-", "") +
    crypto.randomUUID().replaceAll("-", "")
  );
}

export function readSessionCookie(req: NextRequest): string | null {
  const raw = req.cookies.get(SESSION_COOKIE)?.value?.trim() ?? "";
  return isSessionToken(raw) ? raw : null;
}

export type ResolvedSession = {
  playerId: string;
  token: string;
  issued: boolean;
};

export async function lookupSessionPlayerId(
  token: string
): Promise<string | null> {
  const rows = await sql<{ player_id: string }>(
    "select player_id from player_sessions where id = $1",
    [token]
  );
  return rows[0]?.player_id ?? null;
}

export async function insertPlayerSession(
  token: string,
  playerId: string
): Promise<void> {
  await sql(
    `insert into player_sessions (id, player_id)
     values ($1, $2)
     on conflict (id) do nothing`,
    [token, playerId]
  );
}

export async function resolveWorldSession(
  req: NextRequest
): Promise<ResolvedSession> {
  const token = readSessionCookie(req);
  if (token) {
    const playerId = await lookupSessionPlayerId(token);
    if (playerId) return { playerId, token, issued: false };
  }
  return {
    playerId: crypto.randomUUID(),
    token: issueSessionToken(),
    issued: true,
  };
}

function cookieBase(req: NextRequest) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: req.nextUrl.protocol === "https:",
  };
}

export function attachSessionCookie(
  req: NextRequest,
  res: NextResponse,
  token: string,
  issued: boolean
): NextResponse {
  if (issued) {
    res.cookies.set({
      name: SESSION_COOKIE,
      value: token,
      ...cookieBase(req),
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  res.cookies.set({
    name: PLAYER_COOKIE,
    value: "",
    ...cookieBase(req),
    maxAge: 0,
  });
  return res;
}

export function jsonWithPlayer<T>(
  req: NextRequest,
  body: T,
  _playerId: string,
  _issued: boolean,
  init?: { status?: number }
): NextResponse {
  return NextResponse.json(body, init);
}
