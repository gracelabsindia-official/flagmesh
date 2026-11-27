import { useId } from "react";

/**
 * FlagMesh mark: a two-panel waving flag in violet. Brand artwork, so its colours are fixed
 * rather than themed (the one sanctioned exception to the tokens-only rule).
 */
export function LogoMark({ size = 24, className }: { size?: number; className?: string }) {
  // Unique gradient ids: with duplicate ids, a hidden copy of the logo (e.g. display:none on one
  // breakpoint) would own the gradients and every other copy would render without them.
  const id = useId().replace(/:/g, "");
  const a = `fm-flag-a-${id}`, b = `fm-flag-b-${id}`;
  return (
    <svg width={size} height={size * 0.75} viewBox="0 0 32 24" aria-hidden className={className}>
      <defs>
        <linearGradient id={a} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#7c3aed" /><stop offset="1" stopColor="#4318c9" />
        </linearGradient>
        <linearGradient id={b} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a78bfa" /><stop offset="1" stopColor="#c084fc" />
        </linearGradient>
      </defs>
      <path fill={`url(#${a})`} d="M7.4 1.4C11.3-.1 15.8.5 19.9 3.3L14.9 19.3C12.2 17.6 8.4 17.6 5.6 19.4L1.9 22.4C1.2 22.9.4 22.4.6 21.6Z" />
      <path fill={`url(#${b})`} opacity="0.92" d="M19.9 3.3C23.6 3.9 27.4 3.4 30.7 2.4C31.3 2.2 31.7 2.7 31.5 3.3L28.5 12.7C28.1 13.8 27.3 14.4 26.1 14.5C21.9 14.6 18.4 15.8 15.6 18.6L14.9 19.3Z" />
      <path fill="#b9a4fb" opacity="0.7" d="M3.3 13.6C7.2 11.8 12 11.6 16.9 12.9L14.9 19.3C12.2 17.6 8.4 17.6 5.6 19.4L1.9 22.4C1.2 22.9.4 22.4.6 21.6Z" />
    </svg>
  );
}

/** Mark plus wordmark. `size` is the mark width in px. */
export function Logo({ size = 26, wordmark = false, className }: { size?: number; wordmark?: boolean; className?: string }) {
  if (!wordmark) return <LogoMark size={size} className={className} />;
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ""}`}>
      <LogoMark size={size} />
      <span className="text-[1.0625rem] font-bold tracking-tight text-fg">FlagMesh</span>
    </span>
  );
}
