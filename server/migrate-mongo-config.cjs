/**
 * migrate-mongo configuration.
 *
 * CommonJS (.cjs) on purpose: this package is `"type": "module"`, so a plain
 * .js config would be loaded as ESM. Migrations are standalone scripts that
 * operate on the raw driver `db` handle rather than the Mongoose models, which
 * keeps them stable even as the app models change — so they have no need for
 * the app's ESM imports.
 */
require("dotenv").config();

/**
 * Mirrors config/db.ts: the deployment targets a standalone mongod, which does
 * not support retryable writes. Leaving them on makes writes fail outright.
 */
function withRetryableWritesDisabled(uri) {
  if (/([?&])retryWrites=/i.test(uri)) return uri;
  const separator = uri.includes("?") ? "&" : "?";
  return `${uri}${separator}retryWrites=false`;
}

/** migrate-mongo needs the database name explicitly when it cannot infer one. */
function databaseNameFromUri(uri) {
  try {
    const name = new URL(uri).pathname.replace(/^\//, "");
    return name || undefined;
  } catch {
    return undefined;
  }
}

const uri = process.env.MONGODB_URI;
if (!uri) {
  throw new Error("MONGODB_URI is not configured — migrations need the same connection string as the server");
}

module.exports = {
  mongodb: {
    url: withRetryableWritesDisabled(uri),
    databaseName: databaseNameFromUri(uri),
    options: {},
  },
  migrationsDir: "migrations",
  changelogCollectionName: "demo_panel_changelog",
  // Guards against two deploys running migrations at the same time.
  lockCollectionName: "demo_panel_changelog_lock",
  // 0 leaves the lock without a TTL index, matching the migrate-mongo default.
  lockTtl: 0,
  migrationFileExtension: ".cjs",
  // Hashing would re-run a migration whose file was edited after being applied.
  useFileHash: false,
  moduleSystem: "commonjs",
};
