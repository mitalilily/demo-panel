import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const base = "/opt/demo-panel";
const release = JSON.parse(fs.readFileSync(`${base}/.secrets/admin-release.json`, "utf8"));
if (!release.stage.startsWith(`${base}/releases/admin-operations-`)) throw new Error("Invalid staging directory");
const values = JSON.parse(fs.readFileSync(`${base}/.secrets/credentials.json`, "utf8"));
const require = createRequire(`${base}/app/server/package.json`);
const { MongoClient } = require("mongoose").mongo;
const root = new MongoClient("mongodb://127.0.0.1:27390/admin?retryWrites=false", { auth: { username: "demo_panel_root", password: values.database_root } });
await root.connect();
const test = root.db("demo_panel_feature_test"), password = crypto.randomBytes(32).toString("hex");
await test.command({ createUser: "demo_panel_feature_test", pwd: password, roles: [{ role: "dbOwner", db: "demo_panel_feature_test" }] }).catch(async error => {
  if (error.codeName !== "DuplicateKey" && error.code !== 51003) throw error;
  await test.command({ updateUser: "demo_panel_feature_test", pwd: password, roles: [{ role: "dbOwner", db: "demo_panel_feature_test" }] });
});
const environment = { ...process.env, PATH: `${base}/runtime/node/bin:${process.env.PATH}`, MONGODB_URI: `mongodb://demo_panel_feature_test:${password}@127.0.0.1:27390/demo_panel_feature_test?authSource=demo_panel_feature_test&retryWrites=false`, RUN_CRONS: "false", LOG_LEVEL: "error", NODE_ENV: "test", LOCAL_STORAGE_DIR: `${release.stage}/test-storage` };
try {
  const result = spawnSync(`${base}/runtime/node/bin/node`, ["--import", "tsx", "src/scripts/adminOperationsSmokeTest.ts"], { cwd: path.join(release.stage, "server"), env: environment, stdio: "inherit", timeout: 180000 });
  if (result.status !== 0) throw new Error(`Admin checks failed (${result.status})`);
} finally {
  await test.dropDatabase();
  await test.command({ dropUser: "demo_panel_feature_test" }).catch(() => {});
  await root.close();
}
