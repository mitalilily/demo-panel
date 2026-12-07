import mongoose from "mongoose";
import logger from "./logger.js";

function withRetryableWritesDisabled(uri: string): string {
  if (/([?&])retryWrites=/i.test(uri)) return uri;
  const separator = uri.includes("?") ? "&" : "?";
  return `${uri}${separator}retryWrites=false`;
}

/**
 * host:port/database for the startup log, so it is never ambiguous which
 * database this process is actually talking to. Reads only `host`, which
 * excludes any credentials the URI carries.
 */
function describeTarget(uri: string): string {
  try {
    const parsed = new URL(uri);
    return `${parsed.host}/${parsed.pathname.replace(/^\//, "") || "(default db)"}`;
  } catch {
    return "(unrecognised MONGODB_URI)";
  }
}

export async function connectDB(): Promise<string> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(withRetryableWritesDisabled(uri), {
    // Schema changes reach MongoDB through migrations, never through booting the
    // app. Mongoose would otherwise issue createIndexes for every model on every
    // start: silently (a failed build does not throw, so the app runs happily
    // without the index), repeatedly, and without ever dropping an index the
    // schema no longer declares.
    //
    // Consequence: a fresh database has no indexes until they are applied. Use
    // `npm run indexes:check` to see the difference and `npm run indexes:sync`
    // to apply it.
    autoIndex: false,
    autoCreate: false,
  });
  // Reported in the startup summary rather than on its own line.
  return describeTarget(uri);
}
