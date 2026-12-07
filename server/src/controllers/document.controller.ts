import type { Request, Response } from "express";
import { Order } from "../models/Order.js";
import { getOrderLabel, getOrderInvoice, generateManifest, getBulkOrderLabels } from "../services/documents/index.js";

/**
 * GET /orders/:id/label — Download the shipping label for an order
 */
export async function handleGetLabel(req: Request, res: Response) {
  const order = await Order.findOne({ _id: req.params.id, userId: req.userId! });
  if (!order) {
    res.status(404).json({ success: false, error: "Order not found" });
    return;
  }
  if (!order.awb) {
    res.status(400).json({ success: false, error: "Order does not have an AWB yet" });
    return;
  }

  // ?force=1 bypasses cached label and regenerates fresh
  if (req.query.force === "1" && order.labelUrl) {
    order.labelUrl = undefined as any;
  }

  const { buffer, contentType } = await getOrderLabel(order);

  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `inline; filename="label-${order.awb}.pdf"`,
    "Content-Length": String(buffer.length),
  });
  res.send(buffer);
}

/**
 * POST /orders/labels/bulk — Download one PDF containing labels for selected orders.
 * Body: { orderIds: string[] }
 */
export async function handleGetBulkLabels(req: Request, res: Response) {
  const { orderIds } = req.body;

  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    res.status(400).json({ success: false, error: "orderIds array is required" });
    return;
  }

  const { buffer, contentType, count } = await getBulkOrderLabels(orderIds, req.userId!);

  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `inline; filename="labels-${count}-orders-${Date.now()}.pdf"`,
    "Content-Length": String(buffer.length),
  });
  res.send(buffer);
}

/**
 * GET /orders/:id/invoice — Download the invoice for an order
 */
export async function handleGetInvoice(req: Request, res: Response) {
  const order = await Order.findOne({ _id: req.params.id, userId: req.userId! });
  if (!order) {
    res.status(404).json({ success: false, error: "Order not found" });
    return;
  }

  // ?force=1 bypasses cached invoice and regenerates fresh
  if (req.query.force === "1" && order.invoiceUrl) {
    order.invoiceUrl = undefined as any;
  }

  const { buffer, contentType } = await getOrderInvoice(order);

  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `inline; filename="invoice-${order.orderId}.pdf"`,
    "Content-Length": String(buffer.length),
  });
  res.send(buffer);
}

/**
 * POST /orders/manifest — Generate a manifest PDF for a batch of orders
 * Body: { orderIds: string[] }
 */
export async function handleGenerateManifest(req: Request, res: Response) {
  const { orderIds } = req.body;

  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    res.status(400).json({ success: false, error: "orderIds array is required" });
    return;
  }

  const { buffer, contentType } = await generateManifest(orderIds, req.userId!);

  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `inline; filename="manifest-${Date.now()}.pdf"`,
    "Content-Length": String(buffer.length),
  });
  res.send(buffer);
}
