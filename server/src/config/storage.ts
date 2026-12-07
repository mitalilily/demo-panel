import { S3Client } from "@aws-sdk/client-s3";
import logger from "./logger.js";

/*

* S3-compatible client for AWS S3, Cloudflare R2, DigitalOcean Spaces, MinIO, etc.
 *
 * Primary env names:
 *   S3_ENDPOINT
 *   S3_REGION
 *   S3_ACCESS_KEY_ID
 *   S3_SECRET_ACCESS_KEY
 *   S3_BUCKET
 *   S3_FORCE_PATH_STYLE
 *
 * R2 aliases are also supported:
 *   R2_ENDPOINT
 *   R2_REGION
 *   R2_ACCESS_KEY_ID
 *   R2_SECRET_ACCESS_KEY
 *   R2_BUCKET or PROD_BUCKET
 */

function firstEnv(...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

function isR2Configured(): boolean {
  return Boolean(process.env.R2_ENDPOINT?.trim());
}

export function getS3Bucket(): string {
  if (isR2Configured()) {
    return firstEnv("PROD_BUCKET", "R2_BUCKET", "S3_BUCKET") || "courier-documents";
  }
  return firstEnv("S3_BUCKET", "PROD_BUCKET", "R2_BUCKET") || "courier-documents";
}

export function isStorageConfigured(): boolean {
  if (isR2Configured()) {
    return Boolean(
      firstEnv("R2_ENDPOINT") &&
      firstEnv("R2_ACCESS_KEY_ID", "S3_ACCESS_KEY_ID") &&
      firstEnv("R2_SECRET_ACCESS_KEY", "S3_SECRET_ACCESS_KEY"),
    );
  }

  return Boolean(
    firstEnv("S3_ENDPOINT", "R2_ENDPOINT") &&
    firstEnv("S3_ACCESS_KEY_ID", "R2_ACCESS_KEY_ID") &&
    firstEnv("S3_SECRET_ACCESS_KEY", "R2_SECRET_ACCESS_KEY"),
  );
}

let _client: S3Client | null = null;

function getForcePathStyle(): boolean {
  const value = process.env.S3_FORCE_PATH_STYLE;
  if (value == null || value === "") return false;
  return value.toLowerCase() === "true";
}

function stripBucketFromEndpoint(endpoint: string | undefined, bucket: string): string | undefined {
  if (!endpoint) return undefined;

  try {
    const url = new URL(endpoint);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length === 1 && parts[0] === bucket) {
      url.pathname = "/";
      return url.toString().replace(/\/$/, "");
    }
  } catch {
    const escapedBucket = bucket.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return endpoint.replace(new RegExp(`/${escapedBucket}/?$`), "");
  }

  return endpoint;
}

export function getS3Client(): S3Client {
  if (!_client) {
    if (!isStorageConfigured()) {
      logger.warn("[Storage] S3 not configured - documents will not be persisted to cloud storage");
    }

    const bucket = getS3Bucket();
    const endpoint = stripBucketFromEndpoint(
      isR2Configured() ? firstEnv("R2_ENDPOINT", "S3_ENDPOINT") : firstEnv("S3_ENDPOINT", "R2_ENDPOINT"),
      bucket,
    );

    _client = new S3Client({
      endpoint,
      region: isR2Configured()
        ? firstEnv("R2_REGION", "S3_REGION") || "auto"
        : firstEnv("S3_REGION", "R2_REGION") || "auto",
      credentials: {
        accessKeyId: isR2Configured()
          ? firstEnv("R2_ACCESS_KEY_ID", "S3_ACCESS_KEY_ID") || ""
          : firstEnv("S3_ACCESS_KEY_ID", "R2_ACCESS_KEY_ID") || "",
        secretAccessKey: isR2Configured()
          ? firstEnv("R2_SECRET_ACCESS_KEY", "S3_SECRET_ACCESS_KEY") || ""
          : firstEnv("S3_SECRET_ACCESS_KEY", "R2_SECRET_ACCESS_KEY") || "",
      },
      forcePathStyle: getForcePathStyle(),
    });
  }
  return _client;
}
