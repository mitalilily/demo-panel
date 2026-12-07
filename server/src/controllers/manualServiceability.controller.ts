import type { Request, Response } from "express";
import {
  listManualPincodes,
  addSinglePincode,
  bulkImportPincodes,
  deletePincode,
  togglePincode,
  rollbackBatch,
  createManualOrder,
  getUserPickupAddresses,
  getManualPincodeStates,
} from "../services/manualServiceability.js";

// ── Pincodes ──

export async function handleListManualPincodes(req: Request, res: Response) {
  const result = await listManualPincodes({
    courierId: req.params.courierId,
    search: req.query.search as string | undefined,
    state: req.query.state as string | undefined,
    isActive: req.query.isActive as string | undefined,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
  });
  res.json(result);
}

export async function handleAddSinglePincode(req: Request, res: Response) {
  const doc = await addSinglePincode({
    courierId: req.params.courierId,
    pincode: req.body.pincode,
  });
  res.status(201).json({ message: "Pincode added", pincode: doc });
}

export async function handleBulkImportPincodes(req: Request, res: Response) {
  const result = await bulkImportPincodes({
    courierId: req.params.courierId,
    entries: req.body.entries,
  });
  res.status(201).json({ message: "Bulk import completed", ...result });
}

export async function handleDeletePincode(req: Request, res: Response) {
  await deletePincode(req.params.id);
  res.json({ message: "Pincode deleted" });
}

export async function handleTogglePincode(req: Request, res: Response) {
  const doc = await togglePincode(req.params.id);
  res.json({
    message: `Pincode ${doc.isActive ? "activated" : "deactivated"}`,
  });
}

export async function handleRollbackBatch(req: Request, res: Response) {
  const result = await rollbackBatch(req.params.batchId);
  res.json({ message: "Batch rolled back", ...result });
}

export async function handleGetPincodeStates(req: Request, res: Response) {
  const states = await getManualPincodeStates(req.params.courierId);
  res.json({ states });
}

// ── Orders ──

export async function handleCreateManualOrder(req: Request, res: Response) {
  const order = await createManualOrder(req.body);
  res.status(201).json({
    message: "Manual order created",
    order: {
      id: order._id,
      orderId: order.orderId,
      awb: order.awb,
      status: order.status,
      totalCharge: order.rate.totalCharge,
    },
  });
}

export async function handleGetUserPickupAddresses(req: Request, res: Response) {
  const addresses = await getUserPickupAddresses(req.params.userId);
  res.json({ addresses });
}
