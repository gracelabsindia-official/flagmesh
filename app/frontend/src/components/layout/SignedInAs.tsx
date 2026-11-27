"use client";

import { roleName } from "@/features/governance/roles";
import { useApi } from "@/hooks/useApi";
import { cx } from "@/lib/cx";
import { api } from "@/services/api";

function initials(name: string) {
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

/** Who is signed in, and their role in this workspace, at the bottom of the sidebar. */
export function SignedInAs({ ws, mini }: { ws: string; mini: boolean }) {
  const me = useApi(() => api.me(ws), [ws]);
  const user = me.data?.user;
  if (!user) return null;
  const role = roleName(me.data?.role);
  return (
    <div className={cx("flex items-center gap-2.5 border-t border-nav-line px-4 py-3", mini && "lg:justify-center lg:px-0")}
      title={mini ? `${user.display_name}, ${role}` : undefined}>
      <span aria-hidden className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-fg">
        {initials(user.display_name)}
      </span>
      <span className={cx("min-w-0 leading-tight", mini && "lg:sr-only")}>
        <span className="block truncate text-sm font-medium text-nav-fg">{user.display_name}</span>
        <span className="block truncate text-xs text-nav-muted">{role}{user.break_glass ? " · break-glass" : ""}</span>
      </span>
    </div>
  );
}
