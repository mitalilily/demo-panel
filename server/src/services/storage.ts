import fs from "fs/promises";
import path from "path";
import { PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getS3Client, getS3Bucket, isStorageConfigured } from "../config/storage.js";
import logger from "../config/logger.js";

const TAG = "[Storage]";

/*
 * Development only: with no S3/R2 credentials, files are kept on disk under
 * server/.local-storage so uploads (KYC documents, invoices) can be exercised
 * locally. Never used outside NODE_ENV=development.
 */
const LOCAL_STORAGE_DIR = path.resolve(process.env.LOCAL_STORAGE_DIR || path.join(process.cwd(), ".local-storage"));

const LOCAL_CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".csv": "text/csv",
};

function useLocalDisk(): boolean {
  return process.env.STORAGE_DRIVER === "local" || (process.env.NODE_ENV === "development" && !isStorageConfigured());
}

function localPath(key: string): string {
  const target = path.resolve(LOCAL_STORAGE_DIR, key);
  if (!target.startsWith(LOCAL_STORAGE_DIR + path.sep)) {
    throw new Error(`Invalid storage key: ${key}`);
  }
  return target;
}

/**
 * Upload a buffer to storage. Returns the storage key.
 */
export async function uploadDocument(
  key: string,
  buffer: Buffer,
  contentType: string,
): Promise<string> {
  if (useLocalDisk()) {
    const target = localPath(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, buffer);
    logger.info(`${TAG} Saved to local disk (no bucket configured) — ${key} (${buffer.length} bytes)`);
    return key;
  }

  if (!isStorageConfigured()) {
    throw new Error("S3 storage is not configured. Set S3_ENDPOINT, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.");
  }

  const client = getS3Client();
  await client.send(
    new PutObjectCommand({
      Bucket: getS3Bucket(),
      Key: key,
      Body: buffer,
      ContentType: contentType,
    }),
  );
  logger.info(`${TAG} Uploaded to S3 — ${key} (${buffer.length} bytes)`);
  return key;
}

/**
 * Download a document from storage. Returns the buffer and content type.
 */
export async function downloadDocument(
  key: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  if (useLocalDisk()) {
    try {
      const buffer = await fs.readFile(localPath(key));
      const contentType = LOCAL_CONTENT_TYPES[path.extname(key).toLowerCase()] || "application/octet-stream";
      return { buffer, contentType };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      // Same shape the S3 client throws, so callers' "missing file" handling still applies
      throw Object.assign(new Error(`Document not found: ${key}`), { name: "NoSuchKey" });
    }
  }

  if (!isStorageConfigured()) {
    throw new Error("S3 storage is not configured. Set S3_ENDPOINT, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.");
  }

  const client = getS3Client();
  const response = await client.send(
    new GetObjectCommand({ Bucket: getS3Bucket(), Key: key }),
  );
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
  }
  return {
    buffer: Buffer.concat(chunks),
    contentType: response.ContentType || "application/octet-stream",
  };
}

/**
 * Build the storage key for a document.
 */
export function buildDocumentKey(
  userId: string,
  orderId: string,
  docType: "label" | "invoice" | "manifest",
  ext = "pdf",
): string {
  return `documents/${userId}/${docType}/${orderId}.${ext}`;
}
