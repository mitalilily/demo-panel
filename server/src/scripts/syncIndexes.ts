/**
 * Reconciles MongoDB indexes with what the Mongoose schemas declare.
 *
 * This replaces Mongoose `autoIndex`, which config/db.ts disables. autoIndex ran
 * on every boot, swallowed build failures, and never dropped an index the schema
 * had stopped declaring. Running it deliberately instead makes index state
 * something you can inspect and review.
 *
 *   npm run indexes:check    report the difference, change nothing (default)
 *   npm run indexes:sync     apply the difference
 *
 * WARNING: applying DROPS any index the schemas do not declare. If an index was
 * added by hand against production to rescue a slow query, it will be removed.
 * Always read the check output before applying.
 */
import dotenv from "dotenv";
import mongoose from "mongoose";
import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();

const apply = process.argv.includes("--apply");

/** Importing every model file is what registers it on the mongoose instance. */
async function loadAllModels(): Promise<number> {
  const modelsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "models");
  const entries = await readdir(modelsDir);
  const files = entries.filter((f) => /\.(ts|js)$/.test(f) && !f.endsWith(".d.ts"));

  for (const file of files) {
    await import(`../models/${file.replace(/\.(ts|js)$/, ".js")}`);
  }
  return files.length;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured");

  const fileCount = await loadAllModels();
  await mongoose.connect(uri.includes("retryWrites=") ? uri : `${uri}${uri.includes("?") ? "&" : "?"}retryWrites=false`, { autoIndex: false, autoCreate: false });

  const names = Object.keys(mongoose.models).sort();
  console.log(`${apply ? "APPLYING" : "DRY RUN"} — ${names.length} models from ${fileCount} files\n`);

  let toCreateTotal = 0;
  let toDropTotal = 0;
  const problems: string[] = [];

  for (const name of names) {
    const model = mongoose.models[name];
    try {
      // diffIndexes reports without touching anything.
      const diff = await model.diffIndexes();
      const toCreate = diff.toCreate || [];
      const toDrop = diff.toDrop || [];
      if (toCreate.length === 0 && toDrop.length === 0) continue;

      toCreateTotal += toCreate.length;
      toDropTotal += toDrop.length;

      console.log(`${name} (${model.collection.collectionName})`);
      for (const idx of toCreate) console.log(`   + create ${JSON.stringify(idx)}`);
      for (const idx of toDrop) console.log(`   - DROP   ${JSON.stringify(idx)}`);

      if (apply) {
        await model.syncIndexes();
        console.log(`   applied`);
      }
    } catch (err) {
      const message = (err as Error).message;
      problems.push(`${name}: ${message}`);
      console.log(`${name} — FAILED: ${message}`);
    }
  }

  console.log("");
  if (toCreateTotal === 0 && toDropTotal === 0) {
    console.log("Indexes already match the schemas — nothing to do.");
  } else if (apply) {
    console.log(`Applied: ${toCreateTotal} created, ${toDropTotal} dropped.`);
  } else {
    console.log(`Would create ${toCreateTotal} and DROP ${toDropTotal} index(es).`);
    console.log(`Re-run with "npm run indexes:sync" to apply.`);
  }

  if (problems.length > 0) {
    console.error(`\n${problems.length} model(s) failed:`);
    for (const p of problems) console.error(`  ${p}`);
  }

  await mongoose.disconnect();
  process.exit(problems.length > 0 ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
