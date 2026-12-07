import { Courier } from "../models/Courier.js";
import { FshipProvider } from "./providers/FshipProvider.js";
import logger from "../config/logger.js";

const TAG = "[FshipCourierSync]";

function asString(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function pickCourierId(row: Record<string, unknown>): string {
  return asString(row.courierId || row.CourierId || row.id || row.courier_id || row.courierid);
}

function pickCourierName(row: Record<string, unknown>, id: string): string {
  return asString(row.courierName || row.CourierName || row.name || row.courier_name || row.couriername) || `F_BD Courier ${id}`;
}

export async function upsertFshipFallbackCourier(): Promise<void> {
  await Courier.findOneAndUpdate(
    { name: "F_BD Surface", serviceProvider: "fship" },
    {
      $set: {
        name: "F_BD Surface",
        serviceProvider: "fship",
        courierType: "delivery",
        businessType: ["b2c"],
        logo: null,
        metaData: { mode: "surface", integrationType: "b2c" },
      },
      $setOnInsert: { isEnabled: true },
    },
    { upsert: true, returnDocument: "after" },
  );
}

export async function syncFshipCouriers(): Promise<{ synced: number; skipped: boolean; error?: string }> {
  await upsertFshipFallbackCourier();

  const provider = new FshipProvider();
  const list = await provider.listCouriers();
  if (!list.success) {
    logger.warn(`${TAG} API courier sync skipped: ${list.error}`);
    return { synced: 0, skipped: true, error: list.error };
  }

  let synced = 0;
  for (const row of list.couriers || []) {
    const id = pickCourierId(row);
    if (!id) continue;
    const name = pickCourierName(row, id);
    const logo = asString(row.logo || row.logoUrl || row.image);
    const mode = asString(row.mode || row.serviceType || row.service_type).toLowerCase().includes("air") ? "air" : "surface";

    await Courier.findOneAndUpdate(
      { serviceProvider: "fship", "metaData.fshipCourierId": id },
      {
        $set: {
          name,
          serviceProvider: "fship",
          courierType: "delivery",
          businessType: ["b2c"],
          logo: logo || null,
          metaData: {
            mode,
            integrationType: "b2c",
            fshipCourierId: id,
            fshipCourierName: name,
          },
        },
        $setOnInsert: { isEnabled: true },
      },
      { upsert: true, returnDocument: "after" },
    );
    synced += 1;
  }

  logger.info(`${TAG} Synced ${synced} Fship courier(s)`);
  return { synced, skipped: false };
}
