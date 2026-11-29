import Link from "next/link";
import { Eye } from "lucide-react";

// The public demo is read-only for everyone (FLAGMESH_READ_ONLY_WORKSPACES): the API refuses every
// change, /me grants reading only so action buttons stay hidden, and this says why.

export function ReadOnlyBanner() {
  return (
    <div role="status" className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 shadow-1">
      <span className="inline-flex size-9 items-center justify-center rounded-xl bg-accent-soft text-accent"><Eye size={17} aria-hidden /></span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">Demo workspace · read-only</p>
        <p className="text-muted">Look around freely: everything here is real, and nothing can be changed. Create an account to run it on your own company.</p>
      </div>
      <Link href="/login?mode=signup" className="fm-chunky inline-flex h-9 items-center rounded-xl bg-accent px-3 text-sm font-semibold text-accent-fg hover:bg-accent-hover">
        Create an account
      </Link>
    </div>
  );
}
