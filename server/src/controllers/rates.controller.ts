import type { Request, Response } from "express";
import { fetchRate, ShipmentMode } from "../services/delhivery.js";

export async function handleGetDelhiveryRate(req: Request, res: Response) {
  const { o_pin, d_pin, cgm, md, pt, ss, l, b, h, ipkg_type } = req.query;

  const data = await fetchRate({
    originPin: o_pin as string,
    destinationPin: d_pin as string,
    weightGrams: Number(cgm),
    mode: (md as ShipmentMode) ?? ShipmentMode.Surface,
    paymentType: pt as "Pre-paid" | "COD" | undefined,
    shipmentStatus: ss as "Delivered" | "RTO" | "DTO" | undefined,
    length: l !== undefined ? Number(l) : undefined,
    breadth: b !== undefined ? Number(b) : undefined,
    height: h !== undefined ? Number(h) : undefined,
    packageType: ipkg_type as string | undefined,
  });

  res.json(data);
}
