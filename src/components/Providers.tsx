"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "@/components/I18nProvider";
import { LifeProvider } from "@/components/LifeProvider";
import { BgmProvider } from "@/components/BgmProvider";
import { AppChrome } from "@/components/AppChrome";
import { PhoneShell } from "@/components/PhoneShell";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <LifeProvider>
        <BgmProvider>
          <PhoneShell>
            <AppChrome>{children}</AppChrome>
          </PhoneShell>
        </BgmProvider>
      </LifeProvider>
    </I18nProvider>
  );
}
