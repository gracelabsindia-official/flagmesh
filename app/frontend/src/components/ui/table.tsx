"use client";

import type { ReactNode } from "react";

import { cx } from "@/lib/cx";

import { Pager, usePager } from "./pager";

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
}

/**
 * Dense, keyboard-friendly data table. Rows become links when `href` is provided. Long tables are
 * paged (`pageSize`, default 25) so nobody scrolls through hundreds of rows.
 */
export function DataTable<T>({ columns, rows, rowKey, href, caption, pageSize = 25, noun = "rows" }: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  href?: (row: T) => string;
  caption?: string;
  pageSize?: number;
  noun?: string;
}) {
  const pager = usePager(rows, pageSize);
  return (
    <div>
    <div className="overflow-x-auto overflow-y-hidden rounded-lg border border-border bg-surface">
      <table className="w-full border-collapse text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-border bg-surface-2/60">
            {columns.map((c) => (
              <th key={c.key} scope="col"
                className={cx("h-9 px-3 text-left text-xs font-medium whitespace-nowrap text-subtle", c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pager.slice.map((row) => (
            <tr key={rowKey(row)} className="border-b border-border last:border-0 hover:bg-surface-2/50">
              {columns.map((c, i) => (
                <td key={c.key} className={cx("h-10 px-3 align-middle", i === 0 && "min-w-48", c.className)}>
                  {i === 0 && href ? (
                    <a href={href(row)} className="font-medium text-fg hover:text-accent hover:underline">
                      {c.cell(row)}
                    </a>
                  ) : c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <Pager {...pager} noun={noun} />
    </div>
  );
}
