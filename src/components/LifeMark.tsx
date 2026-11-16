/** Shared life-currency mark — one hourglass, same optical size as hit-game wallets. */
export function LifeMark({
  size = 18,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M7 3.5h10M7 20.5h10" />
      <path d="M8 3.5c0 4.2 2.6 5.6 4 8.5 1.4-2.9 4-4.3 4-8.5" />
      <path d="M8 20.5c0-4.2 2.6-5.6 4-8.5 1.4 2.9 4 4.3 4 8.5" />
    </svg>
  );
}
