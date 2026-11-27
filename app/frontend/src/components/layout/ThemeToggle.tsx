"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

import { cx } from "@/lib/cx";

type Mode = "light" | "dark" | "system";

function apply(mode: Mode) {
  const dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function ThemeToggle({ onDark = false }: { onDark?: boolean } = {}) {
  const [mode, setMode] = useState<Mode>("light");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("fm-theme") as Mode | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync with persisted preference after hydration
      if (saved) setMode(saved);
    } catch { /* storage unavailable: keep default */ }
  }, []);
  const choose = (m: Mode) => {
    setMode(m);
    apply(m);
    try { localStorage.setItem("fm-theme", m); } catch { /* ignore */ }
  };
  const opts: [Mode, typeof Sun, string][] = [["light", Sun, "Light"], ["dark", Moon, "Dark"], ["system", Monitor, "System"]];
  return (
    <div role="radiogroup" aria-label="Theme" className={cx("flex rounded-md border p-0.5", onDark ? "border-nav-line" : "border-border")}>
      {opts.map(([m, Icon, label]) => (
        <button key={m} type="button" role="radio" aria-checked={mode === m} aria-label={label} title={label}
          onClick={() => choose(m)}
          className={cx("rounded p-1", onDark
            ? (mode === m ? "bg-nav-active text-nav-fg" : "text-nav-muted hover:text-nav-fg")
            : (mode === m ? "bg-surface-2 text-fg" : "text-subtle hover:text-fg"))}>
          <Icon size={13} aria-hidden />
        </button>
      ))}
    </div>
  );
}
