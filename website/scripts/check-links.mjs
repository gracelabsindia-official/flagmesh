// Verifies every internal link and asset in the built site resolves to a file in dist/.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const dist = new URL("../dist/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const files = [];
const walk = (d) => readdirSync(d).forEach((f) => {
  const p = join(d, f);
  statSync(p).isDirectory() ? walk(p) : p.endsWith(".html") && files.push(p);
});
walk(dist);

const resolve = (href) => {
  const clean = href.split(/[?#]/)[0];
  const p = join(dist, clean);
  return [p, join(p, "index.html"), `${p}.html`].some((c) => existsSync(c) && statSync(c).isFile());
};

let broken = 0;
for (const f of files) {
  for (const [, href] of readFileSync(f, "utf8").matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (!href.startsWith("/") || href.startsWith("//")) continue;
    if (!resolve(href)) { broken++; console.log(`BROKEN ${href} in ${f.slice(dist.length)}`); }
  }
}
console.log(`${files.length} pages checked, ${broken} broken internal links`);
process.exit(broken ? 1 : 0);
