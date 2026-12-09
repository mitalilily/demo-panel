import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import { stat, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = process.env.PANEL;
if (!["client", "admin", "franchise"].includes(app)) throw new Error("PANEL must be client, admin or franchise");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", app, "dist");
const port = Number(process.env.PORT || (app === "client" ? 5111 : app === "admin" ? 5112 : 5114));
const apiPort = Number(process.env.API_PORT || 5113);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2", ".ttf": "font/ttf", ".webp": "image/webp", ".pdf": "application/pdf" };
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (/^\/(api(?:\/|$)|socket\.io(?:\/|$))/.test(req.url || "")) {
    const upstream = http.request({ hostname: "127.0.0.1", port: apiPort, path: req.url, method: req.method,
      headers: { ...req.headers, "x-forwarded-for": req.headers["x-forwarded-for"] || req.socket.remoteAddress, "x-forwarded-proto": req.headers["x-forwarded-proto"] || "http" } }, response => {
      res.writeHead(response.statusCode || 502, response.headers); response.pipe(res);
    });
    upstream.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end("API temporarily unavailable"); });
    req.pipe(upstream); return;
  }
  if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405); res.end(); return; }
  try {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://localhost").pathname);
    let file = path.resolve(root, "." + pathname);
    if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403); res.end(); return; }
    if (pathname.split("/").some(segment => segment.startsWith("."))) { res.writeHead(404); res.end(); return; }
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) {
      if (path.extname(pathname)) { res.writeHead(404); res.end(); return; }
      file = path.join(root, "index.html");
    }
    res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
    res.setHeader("Cache-Control", file.includes(path.sep + "assets" + path.sep) ? "public, max-age=31536000, immutable" : "no-cache");
    if (req.method === "HEAD") { res.end(); return; }
    fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
  } catch { if (!res.headersSent) res.writeHead(400); res.end("Invalid request"); }
});
server.on("upgrade", (req, socket, head) => {
  if (!req.url?.startsWith("/socket.io/")) { socket.destroy(); return; }
  const upstream = net.connect(apiPort, "127.0.0.1", () => {
    upstream.write(req.method + " " + req.url + " HTTP/" + req.httpVersion + "\r\n");
    for (let i = 0; i < req.rawHeaders.length; i += 2) upstream.write(req.rawHeaders[i] + ": " + req.rawHeaders[i + 1] + "\r\n");
    upstream.write("\r\n"); if (head.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});
server.listen(port, process.env.HOST || "0.0.0.0", () => console.log("SearchCraft " + app + " listening on " + port));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
