import "dotenv/config";
import express from "express";
import { createServer } from "http";
import path from "path";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import { connectDB } from "./config/db.js";
import logger, { logStartupSummary } from "./config/logger.js";
import { registry } from "./config/metrics.js";
import { metricsMiddleware } from "./middleware/metrics.js";
import routes from "./routes/index.js";
import { seedAdminUser } from "./seeds/adminUser.js";
import { seedAdminRolePresets } from "./seeds/rolePresets.js";
import { seedPlans } from "./services/plan.js";
import { startAllCrons } from "./cron/index.js";
import { initRealtime } from "./services/realtime.js";
import { backfillSettlementIds } from "./services/codRemittance.js";
import { resumeInterruptedBatches } from "./services/bulkOrderBatch.js";
import { loadCourierCostsFromDb } from "./config/courierCost.js";
// Import cron jobs so they self-register
import "./cron/invoiceCron.js";
import "./cron/trackingCron.js";
import "./cron/bulkOrderCron.js";

dotenv.config();

const app = express();
app.set("trust proxy", "loopback");
const PORT = process.env.PORT ?? 3001;
const HTTP_REQUEST_TIMEOUT_MS = Number(process.env.HTTP_REQUEST_TIMEOUT_MS ?? 10 * 60 * 1000);
const HTTP_HEADERS_TIMEOUT_MS = Number(process.env.HTTP_HEADERS_TIMEOUT_MS ?? HTTP_REQUEST_TIMEOUT_MS + 60 * 1000);

const morganStream = { write: (msg: string) => logger.http(msg.trimEnd()) };

app.use(helmet());
app.use(morgan(":method :url :status :res[content-length] – :response-time ms", { stream: morganStream }));
const allowedOrigins = [
  process.env.CLIENT_URL,
  process.env.FRANCHISE_URL,
  process.env.ADMIN_URL
].filter(Boolean);


app.use(cors({
  origin: function (origin, callback) {
    // allow requests with no origin
    if (!origin) return callback(null, true);

    if (
      allowedOrigins.includes(origin) ||
      /\.myshopify\.com$/.test(origin) ||
      origin === "https://admin.shopify.com" ||
      /\.ngrok-free\.dev$/.test(origin) ||
      /\.ngrok\.io$/.test(origin)
    ) {
      return callback(null, true);
    } else {
      return callback(new Error("CORS not allowed"));
    }
  },
  credentials: true,

  exposedHeaders: ["Content-Disposition"],
}));


app.use(express.json({
  limit: "10mb",
  // Stash the raw body buffer on the request so webhook routes can verify HMAC signatures.
  verify: (req, _res, buf) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
  },
}));
app.use(cookieParser());

app.use(metricsMiddleware);

app.use(
  ["/assets", "/api/assets"],
  express.static(path.resolve(process.cwd(), "src/assets"), {
    maxAge: "30d",
    immutable: true,
  }),
);

app.get("/metrics", async (req, res) => {
  const token = process.env.METRICS_TOKEN;
  if (token) {
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.status(401).end();
      return;
    }
  }
  res.set("Content-Type", registry.contentType);
  res.end(await registry.metrics());
});

// ── Routes ──
app.use("/api", routes);





// ── Start ──
async function start() {
  const database = await connectDB();
  const { loadStatusOverrides } = await import("./services/operationalSettings.js");
  await loadStatusOverrides();
  const { startWebhookWorker } = await import("./services/webhookQueue.js");
  startWebhookWorker();
  await seedAdminUser();
  await seedAdminRolePresets();
  await seedPlans();
  await backfillSettlementIds();
  await loadCourierCostsFromDb();
  const resumed = await resumeInterruptedBatches();
  const crons = startAllCrons();
  const { startFranchiseWorker } = await import("./services/franchise.js");
  startFranchiseWorker();
  const httpServer = createServer(app);
  httpServer.requestTimeout = HTTP_REQUEST_TIMEOUT_MS;
  httpServer.headersTimeout = HTTP_HEADERS_TIMEOUT_MS;
  initRealtime(httpServer);
  httpServer.listen(Number(PORT), process.env.HOST ?? "127.0.0.1", () => {
    const entries: Array<[string, string]> = [
      ["Server", `http://localhost:${PORT}`],
      ["Database", database],
      ["Environment", process.env.NODE_ENV || "development"],
      ["Log level", logger.level],
      ["Cron jobs", crons.skipped ? "skipped (development)" : `${crons.scheduled} scheduled`],
    ];
    if (resumed.resumed > 0) {
      entries.push(["Resumed batches", `${resumed.resumed} unfinished`]);
    }
    if (resumed.labels > 0) {
      entries.push(["Resumed labels", `${resumed.labels} batch(es)`]);
    }
    logStartupSummary("SearchCraft API", entries);
  });
}

start().catch((err) => {
  logger.error("Failed to start server", err);
  process.exit(1);
});
