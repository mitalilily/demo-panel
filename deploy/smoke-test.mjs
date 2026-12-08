import "dotenv/config";
import assert from "node:assert/strict";
const seller = process.env.CLIENT_URL || "http://127.0.0.1:5111";
const admin = process.env.ADMIN_URL || "http://127.0.0.1:5112";
let passed = 0;
for (const origin of [seller, admin]) {
  const deadline = Date.now() + 30000;
  for (;;) {
    const ready = await fetch(origin + "/api/health", { signal: AbortSignal.timeout(5000) }).then(response => response.ok).catch(() => false);
    if (ready) break;
    if (Date.now() > deadline) throw new Error("Application did not become ready: " + origin);
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}
async function request(origin, route, { method = "GET", body, token, cookie, expected = 200 } = {}) {
  const response = await fetch(origin + "/api" + route, {
    method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: "Bearer " + token } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  assert.equal(response.status, expected, route + ": " + JSON.stringify(data).slice(0, 250));
  passed++;
  return { data, setCookies: response.headers.getSetCookie(), cookie: response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ") };
}
for (const origin of [seller, admin, new URL(process.env.API_PUBLIC_URL || "http://127.0.0.1:5113/api").origin]) await request(origin, "/health");
for (const origin of [seller, admin]) {
  const response = await fetch(origin + "/login");
  assert.equal(response.status, 200);
  assert.match(await response.text(), /SearchCraft/); passed++;
  assert.equal((await fetch(origin + "/.env")).status, 404); passed++;
}
for (const origin of [seller, admin]) {
  const response = await fetch(origin + "/api/health", { headers: { Origin: origin } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.equal(response.headers.get("access-control-allow-credentials"), "true"); passed++;
}
await request(seller, "/orders", { expected: 401 });
const s = await request(seller, "/auth/login", { method: "POST", body: { identifier: process.env.DEMO_SELLER_EMAIL, password: process.env.DEMO_SELLER_PASSWORD } });
if (seller.startsWith("https:")) { assert.ok(s.setCookies.every(value => /;\s*Secure/i.test(value))); passed++; }
assert.ok(s.data.accessToken); assert.ok(s.cookie.includes("demo_panel_rt=")); passed++;
assert.match(s.data.user.merchantId, /^DP-MER-/); passed++;
for (const route of ["/auth/me", "/dashboard/home", "/dashboard/summary", "/orders", "/wallet/balance", "/pickup-addresses", "/profile", "/label-settings", "/notifications", "/support-tickets"])
  await request(seller, route, { token: s.data.accessToken });
await request(admin, "/admin/orders", { token: s.data.accessToken, expected: 403 });
const sr = await request(seller, "/auth/refresh", { method: "POST", cookie: s.cookie });
assert.ok(sr.data.accessToken); passed++;
await request(seller, "/auth/refresh", { method: "POST", cookie: s.cookie, expected: 401 });
await request(admin, "/admin/auth/login", { method: "POST", body: { email: process.env.DEMO_SELLER_EMAIL, password: process.env.DEMO_SELLER_PASSWORD }, expected: 403 });
const a = await request(admin, "/admin/auth/login", { method: "POST", body: { email: process.env.BOOTSTRAP_ADMIN_EMAIL, password: process.env.BOOTSTRAP_ADMIN_PASSWORD } });
if (admin.startsWith("https:")) { assert.ok(a.setCookies.every(value => /;\s*Secure/i.test(value))); passed++; }
assert.equal(a.data.user.role, "superadmin"); assert.ok(a.cookie.includes("demo_panel_admin_rt=")); passed++;
for (const route of ["/admin/auth/me", "/admin/dashboard", "/admin/orders", "/admin/users", "/admin/plans", "/admin/service-providers", "/admin/couriers", "/admin/locations", "/admin/wallets"])
  await request(admin, route, { token: a.data.accessToken });
await request(admin, "/admin/auth/refresh", { method: "POST", cookie: a.cookie });
await request(seller, "/tracking-order?awb=%5B", { expected: 404 });
await request(seller, "/tracking-order?awb=" + "A".repeat(101), { expected: 400 });
await request(seller, "/auth/forgot-password/send-otp", { method: "POST", body: { email: process.env.DEMO_SELLER_EMAIL }, expected: 503 });
for (const [origin, token] of [[seller, sr.data.accessToken], [admin, a.data.accessToken]]) {
  await new Promise((resolve, reject) => {
    const socket = new WebSocket(origin.replace(/^http/, "ws") + "/socket.io/?EIO=4&transport=websocket");
    const timer = setTimeout(() => { socket.close(); reject(new Error("Realtime handshake timed out")); }, 5000);
    socket.addEventListener("message", event => {
      const packet = String(event.data);
      if (packet.startsWith("0")) socket.send("40" + JSON.stringify({ token }));
      else if (packet.startsWith("40")) { clearTimeout(timer); socket.close(); passed++; resolve(); }
      else if (packet.startsWith("44")) { clearTimeout(timer); socket.close(); reject(new Error(packet)); }
      else if (packet === "2") socket.send("3");
    });
    socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Realtime connection failed")); });
  });
}
console.log("PASS: " + passed + " checks covering both panels, API, sessions, role isolation, dashboards, static-file protection, tracking, email availability, and realtime connections.");
