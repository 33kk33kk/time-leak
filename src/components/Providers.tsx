"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "@/components/I18nProvider";
import { LifeProvider } from "@/components/LifeProvider";
import { BgmProvider } from "@/components/BgmProvider";
import { AppChrome } from "@/components/AppChrome";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <LifeProvider>
        <BgmProvider>
          <AppChrome>{children}</AppChrome>
        </BgmProvider>
      </LifeProvider>
    </I18nProvider>
  );
}
