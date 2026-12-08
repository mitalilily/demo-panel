import type { Request, Response } from "express";
import { ShadowfaxProvider } from "../services/providers/ShadowfaxProvider.js";

const provider = new ShadowfaxProvider();

function awbList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value === "string") return value.split(",").map((v) => v.trim()).filter(Boolean);
  return [];
}

export async function handleShadowfaxServiceability(req: Request, res: Response) {
  const result = await provider.listServiceability({
    service: String(req.query.service || "customer_delivery") as any,
    page: req.query.page ? Number(req.query.page) : undefined,
    count: req.query.count ? Number(req.query.count) : undefined,
    pincodes: awbList(req.query.pincodes),
  });
  res.json(result);
}

export async function handleShadowfaxGenerateAwb(req: Request, res: Response) {
  const result = await provider.generateAwbs(Number(req.body.count || 1));
  res.json(result);
}

export async function handleShadowfaxGenerateReverseAwb(req: Request, res: Response) {
  const result = await provider.generateReverseAwbs(Number(req.body.count || 1));
  res.json(result);
}

export async function handleShadowfaxCreateMarketplaceOrder(req: Request, res: Response) {
  const result = await provider.createShadowfaxOrder({ ...req.body, order_type: "marketplace" });
  res.json(result);
}

export async function handleShadowfaxCreateWarehouseOrder(req: Request, res: Response) {
  const result = await provider.createShadowfaxOrder({ ...req.body, order_type: "warehouse" });
  res.json(result);
}

export async function handleShadowfaxCreateReversePickup(req: Request, res: Response) {
  const result = await provider.createReversePickup(req.body);
  res.json(result);
}

export async function handleShadowfaxTrackOrder(req: Request, res: Response) {
  const result = await provider.trackOrder(req.params.awb);
  res.json({ success: Boolean(result), rawResponse: result });
}

export async function handleShadowfaxTrackReversePickup(req: Request, res: Response) {
  const result = await provider.trackReversePickup(req.params.awb);
  res.json({ success: Boolean(result), rawResponse: result });
}

export async function handleShadowfaxBulkTrack(req: Request, res: Response) {
  const result = await provider.bulkTrack(awbList(req.body.awb_numbers || req.body.awbs));
  res.json(result);
}

export async function handleShadowfaxBulkTrackReversePickups(req: Request, res: Response) {
  const result = await provider.bulkTrackReversePickups(awbList(req.body.request_ids || req.body.awb_numbers || req.body.awbs));
  res.json(result);
}

export async function handleShadowfaxUpdateOrder(req: Request, res: Response) {
  const result = await provider.updateOrder(req.body);
  res.json(result);
}

export async function handleShadowfaxUpdateReverseOrder(req: Request, res: Response) {
  const result = await provider.updateReverseOrder(req.body);
  res.json(result);
}

export async function handleShadowfaxUpdateReverseQc(req: Request, res: Response) {
  const result = await provider.updateReverseQc({
    awbNumber: String(req.body.awb_number || req.body.awbNumber || ""),
    qcFlag: Boolean(req.body.qc_flag ?? req.body.qcFlag),
    skuId: req.body.sku_id || req.body.skuId ? String(req.body.sku_id || req.body.skuId) : undefined,
  });
  res.json(result);
}

export async function handleShadowfaxCancelOrder(req: Request, res: Response) {
  const result = await provider.cancelShadowfaxOrder({
    requestId: String(req.body.request_id || req.body.requestId || ""),
    cancelRemarks: String(req.body.cancel_remarks || req.body.cancelRemarks || "Cancelled from SearchCraft"),
  });
  res.json(result);
}

export async function handleShadowfaxCancelReversePickup(req: Request, res: Response) {
  const result = await provider.cancelReversePickup({
    requestId: String(req.body.request_id || req.body.requestId || ""),
    cancelRemarks: String(req.body.cancel_remarks || req.body.cancelRemarks || "Request cancelled by customer"),
  });
  res.json(result);
}

export async function handleShadowfaxEscalation(req: Request, res: Response) {
  const result = await provider.createEscalation({
    awbNumber: String(req.body.awb_number || req.body.awbNumber || ""),
    issueCategory: Number(req.body.issue_category || req.body.issueCategory),
  });
  res.json(result);
}

export async function handleShadowfaxPodDetails(req: Request, res: Response) {
  const result = await provider.getPodDetails(awbList(req.body.awb_numbers || req.body.awbs));
  res.json(result);
}

export async function handleShadowfaxQrCode(req: Request, res: Response) {
  const result = await provider.generateQrCode({
    awbNumber: String(req.body.awb_number || req.body.awbNumber || ""),
    gstin: String(req.body.gstin || ""),
    invoiceNumber: String(req.body.invoice_number || req.body.invoiceNumber || ""),
    invoiceDate: String(req.body.invoice_date || req.body.invoiceDate || ""),
    amount: Number(req.body.amount || 0),
    taxableValue: Number(req.body.taxableValue || req.body.taxable_value || 0),
    gstPercentage: Number(req.body.gstPercentage || req.body.gst_percentage || 0),
    gst: Number(req.body.gst || 0),
    cgst: Number(req.body.cgst || 0),
    sgst: Number(req.body.sgst || 0),
    igst: Number(req.body.igst || 0),
    cess: Number(req.body.cess || 0),
  });
  res.json(result);
}
