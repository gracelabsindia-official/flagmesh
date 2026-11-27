import { defineConfig } from "astro/config";

// Static marketing and documentation site. No analytics, no third-party scripts.
export default defineConfig({
  output: "static",
  trailingSlash: "ignore",
  build: { format: "directory" },
});
