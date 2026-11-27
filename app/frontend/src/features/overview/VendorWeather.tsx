"use client";

import Link from "next/link";
import { CircleAlert, CircleCheck, CircleDashed, CircleX, Globe2, Wrench } from "lucide-react";

import { BrandTile } from "@/components/ui/BrandTile";
import { cx } from "@/lib/cx";
import { vendorLogo } from "@/lib/logos";
import type { VendorStatus } from "@/services/api";
import type { Resource } from "@/types/api";

import { matchResource } from "../insights/VendorStatusPage";

const LOOK: Record<VendorStatus["indicator"], { word: string; icon: typeof CircleCheck; cls: string; ring: string }> = {
  none: { word: "OK", icon: CircleCheck, cls: "text-healthy", ring: "border-border" },
  minor: { word: "Minor", icon: CircleAlert, cls: "text-degraded", ring: "border-degraded/50 bg-degraded-soft" },
  major: { word: "Major", icon: CircleX, cls: "text-unavailable", ring: "border-unavailable/50 bg-unavailable-soft" },
  critical: { word: "Critical", icon: CircleX, cls: "text-unavailable", ring: "border-unavailable/50 bg-unavailable-soft" },
  maintenance: { word: "Maint.", icon: Wrench, cls: "text-accent", ring: "border-accent/40" },
  unknown: { word: "Unknown", icon: CircleDashed, cls: "text-unknown", ring: "border-dashed border-unknown/50" },
};

/** Every vendor as a logo tile with its live state: a weather map leaders read in a second. */
export function VendorWeather({ ws, vendors, resources }: { ws: string; vendors: VendorStatus[] | null; resources: Resource[] | null }) {
  if (!vendors) return <p className="text-sm text-muted">Checking status pages…</p>;
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      {vendors.map((v) => {
        const l = LOOK[v.indicator] ?? LOOK.unknown;
        const mine = matchResource(v, resources);
        return (
          <li key={v.id}>
            <Link href={`/w/${ws}/insights?tab=vendors`} title={`${v.name}: ${v.description || l.word}`}
              className={cx("flex flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-center transition-colors hover:border-border-strong", l.ring)}>
              <BrandTile size="sm" logo={vendorLogo(v.id)} icon={Globe2} />
              <span className="w-full truncate text-[11px] font-medium">{v.name}</span>
              <span className={cx("inline-flex items-center gap-1 text-[11px] font-medium", l.cls)}><l.icon size={11} aria-hidden />{l.word}</span>
              {mine && <span className="sr-only">You depend on this vendor.</span>}
              {mine && <span aria-hidden className="-mt-0.5 h-0.5 w-6 rounded-full bg-accent" />}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
