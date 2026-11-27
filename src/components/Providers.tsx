"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "@/components/I18nProvider";
import { WorldProvider } from "@/components/WorldProvider";
import { LifeProvider } from "@/components/LifeProvider";
import { BgmProvider } from "@/components/BgmProvider";
import { AppChrome } from "@/components/AppChrome";
import { PhoneShell } from "@/components/PhoneShell";
import { UsernameGate } from "@/components/UsernameGate";
import { LaunchSplash } from "@/components/LaunchSplash";
import {
  CrashErrorBoundary,
  CrashGuardListeners,
} from "@/components/CrashGuard";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <CrashErrorBoundary>
        <CrashGuardListeners />
        <WorldProvider>
          <LifeProvider>
            <BgmProvider>
              <PhoneShell>
                <LaunchSplash>
                  <UsernameGate>
                    <AppChrome>{children}</AppChrome>
                  </UsernameGate>
                </LaunchSplash>
              </PhoneShell>
            </BgmProvider>
          </LifeProvider>
        </WorldProvider>
      </CrashErrorBoundary>
    </I18nProvider>
  );
}
