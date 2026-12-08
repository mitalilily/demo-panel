import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getS3Bucket, getS3Client, isStorageConfigured } from "../config/storage.js";
import { downloadDocument, uploadDocument } from "../services/storage.js";

async function main() {
  const local = process.env.STORAGE_DRIVER === "local";
  if (!local && !isStorageConfigured()) throw new Error("Storage is not configured.");
  const key = "smoke-tests/demo-panel-storage-" + Date.now() + ".txt";
  const body = Buffer.from("SearchCraft storage verification " + new Date().toISOString());
  await uploadDocument(key, body, "text/plain");
  try {
    const downloaded = await downloadDocument(key);
    assert.ok(downloaded.buffer.equals(body), "Downloaded bytes must match uploaded bytes");
    if (local) {
      await assert.rejects(() => uploadDocument("../outside-demo-panel.txt", body, "text/plain"), /Invalid storage key/);
    }
  } finally {
    if (local) await fs.unlink(path.resolve(process.env.LOCAL_STORAGE_DIR || ".local-storage", key));
    else await getS3Client().send(new DeleteObjectCommand({ Bucket: getS3Bucket(), Key: key }));
  }
  console.log("PASS: upload, download, cleanup" + (local ? ", and path traversal protection on private VPS storage." : " on cloud storage."));
}
main().catch(err => { console.error(err); process.exitCode = 1; });
