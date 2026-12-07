import type { Request, Response } from "express";
import {
  listProviders,
  getProviderById,
  updateProvider,
  updateCredentials,
  getCredentials,
} from "../services/serviceProvider.js";
import { ServiceProvider } from "../models/ServiceProvider.js";
import { Courier } from "../models/Courier.js";
import { getProvider } from "../services/providers/index.js";
import { EkartProvider } from "../services/providers/EkartProvider.js";
import { uploadDocument, downloadDocument } from "../services/storage.js";

const EKART_SLUGS = ["ekart", "ekart_1kg", "ekart_surface", "ekart_express"] as const;
const EKART_WEBHOOK_URL = process.env.EKART_WEBHOOK_URL || `${process.env.API_PUBLIC_URL ?? "http://localhost:5113/api"}/courier-webhooks/ekart`;
const EKART_WEBHOOK_TOPICS = ["track_updated", "shipment_created", "shipment_recreated"];

export async function handleListProviders(req: Request, res: Response) {
  const page = req.query.page ? Number(req.query.page) : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : undefined;
  const configured = req.query.configured !== undefined
    ? req.query.configured === "true"
    : undefined;
  const result = await listProviders({ page, limit, configured });
  res.json(result);
}

export async function handleGetProvider(req: Request, res: Response) {
  const provider = await getProviderById(req.params.id);
  res.json({ provider });
}

export async function handleUpdateProvider(req: Request, res: Response) {
  await updateProvider(req.params.id, req.body);
  res.json({ message: "Provider updated" });
}

export async function handleUpdateCredentials(req: Request, res: Response) {
  const { type, credentials } = req.body;
  await updateCredentials(req.params.id, type, credentials);
  res.json({ message: `${type.toUpperCase()} credentials updated` });
}

export async function handleGetCredentials(req: Request, res: Response) {
  const creds = await getCredentials(req.params.id);
  res.json(creds);
}

export async function handleRegisterEkartWebhook(req: Request, res: Response) {
  const doc = await ServiceProvider.findById(req.params.id).select("serviceProvider").lean();
  if (!doc) return res.status(404).json({ error: "Provider not found" });

  const slug = doc.serviceProvider;
  if (!(EKART_SLUGS as readonly string[]).includes(slug)) {
    return res.status(400).json({ error: `Provider "${slug}" is not an Ekart provider` });
  }

  const provider = getProvider(slug);
  if (!provider || !(provider instanceof EkartProvider)) {
    return res.status(500).json({ error: `No EkartProvider instance for slug "${slug}"` });
  }

  const secret = process.env.EKART_WEBHOOK_SECRET;
  if (!secret) {
    return res.status(500).json({ error: "EKART_WEBHOOK_SECRET env var is not set" });
  }

  const existing = await provider.listWebhooks();
  if (existing.success && existing.webhooks) {
    const already = existing.webhooks.find((w) => w.url === EKART_WEBHOOK_URL);
    if (already) {
      return res.json({ registered: false, alreadyExists: true, webhook: already });
    }
  }

  const result = await provider.addWebhook({
    url: EKART_WEBHOOK_URL,
    secret,
    topics: EKART_WEBHOOK_TOPICS,
    active: true,
  });

  if (!result.success) {
    const status = result.error === "No token available" ? 400 : 502;
    return res.status(status).json({ error: result.error, rawResponse: result.rawResponse });
  }

  return res.json({ registered: true, webhook: result.webhook });
}

export async function handleListEkartWebhooks(req: Request, res: Response) {
  const doc = await ServiceProvider.findById(req.params.id).select("serviceProvider").lean();
  if (!doc) return res.status(404).json({ error: "Provider not found" });

  const slug = doc.serviceProvider;
  if (!(EKART_SLUGS as readonly string[]).includes(slug)) {
    return res.status(400).json({ error: `Provider "${slug}" is not an Ekart provider` });
  }

  const provider = getProvider(slug);
  if (!provider || !(provider instanceof EkartProvider)) {
    return res.status(500).json({ error: `No EkartProvider instance for slug "${slug}"` });
  }

  const result = await provider.listWebhooks();
  if (!result.success) {
    // No token = credentials not configured yet; return empty list instead of 502
    if (result.error === "No token available") {
      return res.json({ webhooks: [], webhookUrl: EKART_WEBHOOK_URL, credentialsRequired: true });
    }
    return res.status(502).json({ error: result.error });
  }

  return res.json({ webhooks: result.webhooks ?? [], webhookUrl: EKART_WEBHOOK_URL });
}

// Brand slug → slugs that share the same logo
const BRAND_PREFIXES: Record<string, string> = {
  ekart: "ekart",
  delhivery: "delhivery",
  shadowfax: "shadowfax",
  amazon: "amazon",
  fship: "fship",
  xpressbees: "xpressbees",
  nimbuspost: "nimbuspost",
};

/**
 * POST /admin/service-providers/brand-logo
 * Uploads a logo for a brand and saves the URL on all sub-providers of that brand.
 */
export async function handleUploadBrandLogo(req: Request, res: Response) {
  if (!req.file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }

  const brandSlug = (req.body.brandSlug ?? "").toString().toLowerCase().trim();
  if (!brandSlug || !BRAND_PREFIXES[brandSlug]) {
    res.status(400).json({ error: "Invalid brandSlug" });
    return;
  }

  const ext = (req.file.originalname.split(".").pop() ?? "png").toLowerCase();
  const key = `provider-logos/${brandSlug}.${ext}`;
  await uploadDocument(key, req.file.buffer, req.file.mimetype);

  // Build an absolute URL so the client can use it directly without path rewriting.
  // In production behind a reverse proxy the X-Forwarded-* headers carry the real host/proto.
  const proto =
    (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0].trim() ??
    req.protocol;
  const host =
    (req.headers["x-forwarded-host"] as string | undefined)?.split(",")[0].trim() ??
    req.hostname;
  const relativePath = `/api/admin/service-providers/brand-logo/${brandSlug}.${ext}?v=${Date.now()}`;
  const logoUrl = `${proto}://${host}${relativePath}`;

  const prefix = BRAND_PREFIXES[brandSlug];
  const slugRegex = { $regex: `^${prefix}` };
  await Promise.all([
    ServiceProvider.updateMany({ serviceProvider: slugRegex }, { $set: { logoUrl } }),
    Courier.updateMany({ serviceProvider: slugRegex }, { $set: { logo: logoUrl } }),
  ]);

  res.json({ logoUrl });
}

/**
 * GET /admin/service-providers/brand-logo/:filename
 * Serves the uploaded brand logo.
 */
export async function handleServeBrandLogo(req: Request, res: Response) {
  const filename = req.params.filename;
  if (!filename || !/^[a-z0-9_.-]+$/.test(filename)) {
    res.status(400).json({ error: "Invalid filename" });
    return;
  }

  try {
    const { buffer, contentType } = await downloadDocument(`provider-logos/${filename}`);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=300");
    res.send(buffer);
  } catch (err: unknown) {
    const e = err as { name?: string };
    if (e?.name === "NoSuchKey") {
      res.status(404).json({ error: "Logo not found" });
    } else {
      throw err;
    }
  }
}
