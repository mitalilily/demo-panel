import type { Request, Response, NextFunction } from "express";
import { httpRequestDuration, httpRequestsTotal } from "../config/metrics.js";

export function metricsMiddleware(req: Request, res: Response, next: NextFunction) {
  const start = process.hrtime.bigint();

  res.on("finish", () => {
    const routePath = req.route?.path
      ? `${req.baseUrl ?? ""}${req.route.path}`
      : "unmatched";

    const labels = {
      method: req.method,
      route: routePath,
      status_code: String(res.statusCode),
    };

    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    httpRequestDuration.observe(labels, seconds);
    httpRequestsTotal.inc(labels);
  });

  next();
}
