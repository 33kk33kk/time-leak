"use client";

import type { ReactNode } from "react";

/**
 * Desktop / wide viewports: black letterbox with a centered iPhone-width
 * (~390px) content rectangle. Real phones ≤390px fill the width.
 * `transform` makes fixed overlays (modals, death, atmosphere) stay inside
 * the phone frame instead of covering the letterbox.
 */
export function PhoneShell({ children }: { children: ReactNode }) {
  return (
    <div className="phone-letterbox" data-phone-shell>
      <div className="phone-frame flex min-h-0 flex-col">
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
    </div>
  );
}

export default PhoneShell;
