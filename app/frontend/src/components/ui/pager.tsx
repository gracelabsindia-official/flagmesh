"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * Client-side paging for lists already in memory. The page snaps back into range when the list
 * shrinks (for example after filtering), so it never shows an empty page.
 */
export function usePager<T>(items: T[], size = 25) {
  const [want, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(want, pages - 1);
  return { page, pages, setPage, size, total: items.length, slice: items.slice(page * size, page * size + size) };
}

export function Pager({ page, pages, setPage, size, total, noun = "rows" }: {
  page: number; pages: number; setPage: (p: number) => void; size: number; total: number; noun?: string;
}) {
  if (total <= size) return null;
  const from = page * size + 1;
  const to = Math.min(total, from + size - 1);
  const btn = "inline-flex size-8 items-center justify-center rounded-md border border-border bg-surface text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-40 disabled:hover:bg-surface";
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 px-1 pt-3 text-sm text-muted">
      <span className="tnum">{from}–{to} of {total} {noun}</span>
      <span className="flex items-center gap-1.5">
        <button type="button" className={btn} onClick={() => setPage(page - 1)} disabled={page === 0} aria-label="Previous page"><ChevronLeft size={15} /></button>
        <span className="tnum min-w-16 text-center text-xs">page {page + 1} / {pages}</span>
        <button type="button" className={btn} onClick={() => setPage(page + 1)} disabled={page >= pages - 1} aria-label="Next page"><ChevronRight size={15} /></button>
      </span>
    </nav>
  );
}
