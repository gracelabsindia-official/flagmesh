import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/newsreader";
import "./globals.css";

import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: { default: "FlagMesh", template: "%s · FlagMesh" },
  description: "Dependency-aware incident response coordinated through Flagsmith.",
};

// Applies the saved theme before first paint to avoid a flash. Light is the default.
const THEME_SCRIPT = `try{if(location.pathname.indexOf("/login")===0){document.documentElement.dataset.theme="light";throw 0}var t=localStorage.getItem("fm-theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t;else if(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches)document.documentElement.dataset.theme="dark"}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
