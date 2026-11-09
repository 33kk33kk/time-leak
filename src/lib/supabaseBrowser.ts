/**
 * Browser Supabase client helper for live Time Snatch.
 * Safe to import from client components — only uses NEXT_PUBLIC_ keys.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { SupabaseClientLike } from "@/lib/timeSnatchChannel";

export function supabaseBrowserEnvPresent(): boolean {
  return Boolean(
    typeof process !== "undefined" &&
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function createBrowserSupabase(
  accessToken?: string
): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;

  return createClient(url, anon, {
    global: accessToken
      ? { headers: { Authorization: `Bearer ${accessToken}` } }
      : undefined,
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function asSnatchClient(client: SupabaseClient): SupabaseClientLike {
  return client as unknown as SupabaseClientLike;
}
