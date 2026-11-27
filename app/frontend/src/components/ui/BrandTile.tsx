import type { LucideIcon } from "lucide-react";

import { LogoMark } from "@/components/layout/Logo";
import { cx } from "@/lib/cx";
import { initials } from "@/lib/logos";

/**
 * A third-party logo on a small neutral tile. Logos load through <img> from /integrations so an
 * SVG can never run script or clash with page styles. The tile stays light in both themes,
 * because several brand marks are dark. With no logo, `name` gives two-letter initials (an
 * honest placeholder, never a look-alike mark); otherwise the icon.
 */
export function BrandTile({ logo, icon: Icon, flagmesh, name, size = "md", className }: {
  logo?: string; icon?: LucideIcon; flagmesh?: boolean; name?: string; size?: "xs" | "sm" | "md" | "lg"; className?: string;
}) {
  const box = size === "lg" ? "size-14 rounded-2xl" : size === "sm" ? "size-8 rounded-lg" : size === "xs" ? "size-6 rounded-md" : "size-11 rounded-xl";
  const img = size === "lg" ? "size-7" : size === "sm" ? "size-4" : size === "xs" ? "size-3.5" : "size-6";
  const txt = size === "lg" ? "text-base" : size === "xs" ? "text-[9px]" : size === "sm" ? "text-[11px]" : "text-sm";
  return (
    <span className={cx("fm-logo-tile inline-flex shrink-0 items-center justify-center border border-border shadow-1", box, className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- tiny static SVGs; <img> keeps them sandboxed */}
      {logo ? <img src={`/integrations/${logo}.svg`} alt="" className={cx(img, "object-contain")} />
        : flagmesh ? <LogoMark size={size === "lg" ? 30 : 24} />
        : name ? <span aria-hidden className={cx("font-semibold tracking-tight", txt)}>{initials(name)}</span>
        : Icon ? <Icon className={cx(img, "text-accent")} strokeWidth={1.75} aria-hidden /> : null}
    </span>
  );
}
