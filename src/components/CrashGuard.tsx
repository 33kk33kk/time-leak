"use client";

import { Component, useEffect, type ErrorInfo, type ReactNode } from "react";
import {
  installCrashGuard,
  recoverFromUnknownError,
} from "@/lib/crashGuard";

export class CrashErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  componentDidCatch(error: Error, _info: ErrorInfo) {
    if (recoverFromUnknownError(error.message)) return;
    this.setState({ failed: true });
  }

  render() {
    return this.props.children;
  }
}

export function CrashGuardListeners() {
  useEffect(() => installCrashGuard(), []);
  return null;
}
