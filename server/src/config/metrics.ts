import { Registry, collectDefaultMetrics, Histogram, Counter } from "prom-client";

export const registry = new Registry();

registry.setDefaultLabels({
  app: "demopanel-server",
  env: process.env.NODE_ENV ?? "development",
});

collectDefaultMetrics({ register: registry });

export const httpRequestDuration = new Histogram({
  name: "http_request_duration_seconds",
  help: "HTTP request duration in seconds",
  labelNames: ["method", "route", "status_code"],
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

export const httpRequestsTotal = new Counter({
  name: "http_requests_total",
  help: "Total HTTP requests",
  labelNames: ["method", "route", "status_code"],
  registers: [registry],
});

export const courierApiDuration = new Histogram({
  name: "courier_api_duration_seconds",
  help: "Upstream courier provider API call duration in seconds",
  labelNames: ["provider", "operation", "outcome"],
  buckets: [0.1, 0.25, 0.5, 1, 2, 5, 10, 30],
  registers: [registry],
});

export const courierApiTotal = new Counter({
  name: "courier_api_total",
  help: "Total upstream courier provider API calls",
  labelNames: ["provider", "operation", "outcome"],
  registers: [registry],
});

export const businessEventsTotal = new Counter({
  name: "business_events_total",
  help: "Counts of business events (orders, labels, webhooks, payments, etc.)",
  labelNames: ["event", "outcome"],
  registers: [registry],
});
