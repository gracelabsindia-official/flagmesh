"use client";

import { Download } from "lucide-react";

/** Download as PDF through the browser's print dialog (the report has print styles). */
export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-sm font-medium text-fg hover:bg-surface-2">
      <Download size={14} aria-hidden /> Download PDF
    </button>
  );
}
