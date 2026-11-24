"use client";

import { haptic } from "@/lib/haptics";

export type IosToggleProps = {
  on: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  testId?: string;
};

/** iOS-style switch. Binary settings only — not a segmented picker. */
export function IosToggle({
  on,
  onChange,
  label,
  disabled = false,
  testId,
}: IosToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      data-testid={testId}
      data-on={on ? "1" : "0"}
      disabled={disabled}
      className="tl-toggle"
      onClick={() => {
        if (disabled) return;
        const next = !on;
        haptic(10);
        onChange(next);
      }}
    >
      <span className="tl-toggle-knob" aria-hidden />
    </button>
  );
}
