import { AlertTriangle, Inbox, Lock, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

import type { ApiError } from "@/services/api";

import { Button } from "./primitives";

export function LoadingState({ label = "Loading", rows = 4 }: { label?: string; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="space-y-2 py-2">
      <span className="sr-only">{label}…</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-8 animate-pulse rounded-md bg-surface-2" />
      ))}
    </div>
  );
}

export function EmptyState({ title, children, action }: {
  title: string; children?: ReactNode; action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border-strong px-6 py-10 text-center">
      <Inbox size={20} className="text-subtle" aria-hidden />
      <p className="text-sm font-medium text-fg">{title}</p>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  // Not being allowed is not a failure: say it calmly, in the server's plain words, without red.
  if (error.status === 403) {
    return (
      <div role="status" className="flex items-start gap-3 rounded-lg border border-border bg-surface-2/50 px-4 py-3 text-sm">
        <Lock size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />
        <div className="min-w-0"><p className="font-medium text-fg">Not part of your role</p><p className="mt-0.5 text-muted">{error.message}</p></div>
      </div>
    );
  }
  const hint = error.status === 401 ? "Your session has expired. Sign in again."
    : error.status === 503 ? "The FlagMesh API could not be reached. Data shown elsewhere may be stale."
    : null;
  return (
    <div role="alert" className="rounded-lg border border-unavailable/30 bg-unavailable-soft px-4 py-3 text-sm">
      <div className="flex items-start gap-2">
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-unavailable" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-fg">{error.message}</p>
          {hint && <p className="mt-0.5 text-muted">{hint}</p>}
          {error.details != null && (
            <pre className="mt-2 max-h-40 overflow-auto rounded bg-surface px-2 py-1 font-mono text-xs text-muted">
              {JSON.stringify(error.details, null, 2)}
            </pre>
          )}
          {error.correlationId && (
            <p className="mt-1 font-mono text-xs text-subtle">correlation id {error.correlationId}</p>
          )}
        </div>
        {onRetry && (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            <RefreshCw size={12} aria-hidden /> Retry
          </Button>
        )}
      </div>
    </div>
  );
}

/** Render loading/error/empty consistently, then the content. */
export function AsyncBlock<T>({ state, empty, isEmpty, children, loader }: {
  state: { data: T | null; error: ApiError | null; loading: boolean; reload: () => void };
  empty?: ReactNode;
  /** Shown instead of the default skeleton while the first load runs. */
  loader?: ReactNode;
  isEmpty?: (d: T) => boolean;
  children: (d: T) => ReactNode;
}) {
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (state.data === null) return <>{loader ?? <LoadingState />}</>;
  if (empty && isEmpty?.(state.data)) return <>{empty}</>;
  return <>{children(state.data)}</>;
}
