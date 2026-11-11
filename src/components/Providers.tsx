"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "@/components/I18nProvider";
import { LifeProvider } from "@/components/LifeProvider";
import { BgmProvider } from "@/components/BgmProvider";
import { AppChrome } from "@/components/AppChrome";
import { PhoneShell } from "@/components/PhoneShell";
import { UsernameGate } from "@/components/UsernameGate";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <LifeProvider>
        <BgmProvider>
          <PhoneShell>
            <UsernameGate>
              <AppChrome>{children}</AppChrome>
            </UsernameGate>
          </PhoneShell>
        </BgmProvider>
      </LifeProvider>
    </I18nProvider>
  );
}
