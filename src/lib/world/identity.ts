/**
 * Cookie-issued player identity for the shared world (no Supabase Auth).
 */

import { NextRequest, NextResponse } from "next/server";

export const PLAYER_COOKIE = "time_leak_pid";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isPlayerId(value: string | undefined | null): value is string {
  return Boolean(value && UUID_RE.test(value));
}

export function readPlayerCookie(req: NextRequest): string | null {
  const raw = req.cookies.get(PLAYER_COOKIE)?.value?.trim() ?? "";
  return isPlayerId(raw) ? raw : null;
}

export function issuePlayerId(): string {
  return crypto.randomUUID();
}

export type ResolvedPlayerId = {
  playerId: string;
  issued: boolean;
};

export function resolvePlayerId(req: NextRequest): ResolvedPlayerId {
  const existing = readPlayerCookie(req);
  if (existing) return { playerId: existing, issued: false };
  return { playerId: issuePlayerId(), issued: true };
}

export function attachPlayerCookie(
  req: NextRequest,
  res: NextResponse,
  playerId: string,
  issued: boolean
): NextResponse {
  if (!issued) return res;
  res.cookies.set({
    name: PLAYER_COOKIE,
    value: playerId,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    secure: req.nextUrl.protocol === "https:",
  });
  return res;
}

export function jsonWithPlayer<T>(
  req: NextRequest,
  body: T,
  playerId: string,
  issued: boolean,
  init?: { status?: number }
): NextResponse {
  const res = NextResponse.json(body, init);
  return attachPlayerCookie(req, res, playerId, issued);
}
