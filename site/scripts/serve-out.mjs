// Minimal static file server for the exported site in out/. No dependencies.
//   node scripts/serve-out.mjs [port]
// Set SITE_BASE_PATH to serve a build made with the same base path.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";

const root = resolve(process.cwd(), "out");
const port = Number(process.argv[2] ?? process.env.PORT ?? 4173);
const base = (process.env.SITE_BASE_PATH ?? "").replace(/\/+$/, "");
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".txt": "text/plain", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2", ".map": "application/json",
};

async function find(pathname) {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  const candidates = pathname.endsWith("/") ? [join(clean, "index.html")] : [clean, join(clean, "index.html")];
  for (const c of candidates) {
    const file = join(root, c);
    if (!file.startsWith(root)) continue;
    try {
      if ((await stat(file)).isFile()) return file;
    } catch {}
  }
  return null;
}

createServer(async (req, res) => {
  let pathname = new URL(req.url ?? "/", "http://x").pathname;
  if (base) {
    if (!pathname.startsWith(`${base}/`) && pathname !== base) { res.writeHead(404).end("Not found"); return; }
    pathname = pathname.slice(base.length) || "/";
  }
  const file = await find(pathname);
  if (!file) {
    const nf = await find("/404.html");
    res.writeHead(404, { "content-type": types[".html"] });
    res.end(nf ? await readFile(nf) : "Not found");
    return;
  }
  res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
  res.end(await readFile(file));
}).listen(port, "127.0.0.1", () => console.log(`Serving out/ on port ${port}`));
