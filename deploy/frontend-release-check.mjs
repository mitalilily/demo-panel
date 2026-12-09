import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let routes = 0, assets = 0;
async function batch(items, check) {
  for (let i = 0; i < items.length; i += 8) await Promise.all(items.slice(i, i + 8).map(check));
}
for (const [panel, origin] of [["client", process.env.CLIENT_URL], ["admin", process.env.ADMIN_URL]]) {
  assert(origin, `${panel} URL required`);
  const source = await readFile(path.join(root, panel, "src/App.tsx"), "utf8");
  const paths = [...new Set(["/", ...Array.from(source.matchAll(/path=["']([^"']+)["']/g), m => m[1]).filter(value => !value.includes(":") && !value.includes("*")).map(value => "/" + value.replace(/^\//, ""))])];
  const index = await readFile(path.join(root, panel, "dist/index.html"), "utf8");
  await batch(paths, async route => {
    const response = await fetch(origin + route, {signal: AbortSignal.timeout(15000)});
    assert.equal(response.status, 200, `${panel}${route}`);
    assert.equal(await response.text(), index, `${panel}${route}: wrong frontend release`);
    routes++;
  });
  const files = await readdir(path.join(root, panel, "dist"), {recursive: true, withFileTypes: true});
  const resources = files.filter(file => file.isFile()).map(file => path.relative(path.join(root, panel, "dist"), path.join(file.parentPath, file.name)).replaceAll("\\", "/")).filter(file => file !== "index.html");
  await batch(resources, async resource => {
    const response = await fetch(origin + "/" + resource, {method:"HEAD", signal:AbortSignal.timeout(15000)});
    assert.equal(response.status, 200, `${panel}/${resource}`);
    assert.notEqual(response.headers.get("content-type"), "text/html; charset=utf-8", resource);
    assets++;
  });
  const javascript = resources.find(file => /^assets\/index-.*\.js$/.test(file));
  assert(javascript);
  const compressed = await fetch(origin + "/" + javascript, {headers:{"Accept-Encoding":"gzip"}});
  assert.equal(compressed.headers.get("content-encoding"), "gzip", `${panel}: JavaScript compression`);
  await compressed.arrayBuffer();
}
console.log(`PASS: ${routes} frontend route delivery checks, ${assets} static assets, and gzip on both panels. These are HTTP checks, not browser interaction tests.`);
