import Link from "next/link";
import { SnatchLobby } from "@/components/SnatchLobby";

export default function SnatchPage() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-14">
      <div className="max-w-2xl">
        <p className="font-display text-4xl tracking-tight text-life sm:text-5xl">
          Time Snatch
        </p>
        <h1 className="mt-4 text-lg font-medium text-stone-200 sm:text-xl">
          Stake 1,800T. Forty-five seconds. One of you walks away richer.
        </h1>
        <p className="mt-3 max-w-lg text-sm leading-relaxed text-stone-500">
          SNATCH, GUARD, CHARGE — simultaneous RPS with match lives. Without
          Supabase env you duel a local bot; live mode uses{" "}
          <code className="text-stone-400">create_time_snatch_match</code> /{" "}
          <code className="text-stone-400">join_time_snatch_match</code> and the
          arena Realtime channel.
        </p>
      </div>

      <div className="mt-12">
        <SnatchLobby />
      </div>

      <Link
        href="/"
        className="mt-14 inline-block text-sm text-life underline-offset-4 hover:underline"
      >
        ← Back to life
      </Link>
    </div>
  );
}
