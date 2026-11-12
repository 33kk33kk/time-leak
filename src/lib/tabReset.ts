/** Bottom-nav “reset to tab default” bus (phone keep-alive panes). */

export type TabResetId = "home" | "snatch" | "invest" | "territory";

export const TAB_RESET_EVENT = "time-leak:tab-reset";

export function emitTabReset(tab: TabResetId): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(TAB_RESET_EVENT, { detail: { tab } })
  );
}

export function tabFromHref(href: string): TabResetId {
  if (href.startsWith("/snatch")) return "snatch";
  if (href.startsWith("/invest")) return "invest";
  if (href.startsWith("/territory")) return "territory";
  return "home";
}
