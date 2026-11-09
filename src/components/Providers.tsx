"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "@/components/I18nProvider";
import { LifeProvider } from "@/components/LifeProvider";
import { AppChrome } from "@/components/AppChrome";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <LifeProvider>
        <AppChrome>{children}</AppChrome>
      </LifeProvider>
    </I18nProvider>
  );
}
