import type { Request, Response } from "express";
import {
  listAddresses,
  getAddress,
  createAddress,
  updateAddress,
  deleteAddress,
  setPrimary,
} from "../services/pickupAddress.js";
import { DelhiveryProvider } from "../services/providers/DelhiveryProvider.js";

// ── List Addresses ──

export async function handleListAddresses(req: Request, res: Response) {
  const addresses = await listAddresses(req.userId!);
  res.json({ addresses });
}

// ── Get Address ──

export async function handleGetAddress(req: Request, res: Response) {
  const address = await getAddress(req.userId!, req.params.id);
  res.json({ address });
}

// ── Create Address ──

export async function handleCreateAddress(req: Request, res: Response) {
  const address = await createAddress(req.userId!, req.body);
  res.status(201).json({ message: "Address created", address });
}

// ── Update Address ──

export async function handleUpdateAddress(req: Request, res: Response) {
  const address = await updateAddress(req.userId!, req.params.id, req.body);
  res.json({ message: "Address updated", address });
}

// ── Delete Address ──

export async function handleDeleteAddress(req: Request, res: Response) {
  await deleteAddress(req.userId!, req.params.id);
  res.json({ message: "Address deleted" });
}

// ── Set Primary ──

export async function handleSetPrimary(req: Request, res: Response) {
  const address = await setPrimary(req.userId!, req.params.id);
  res.json({ message: "Primary address updated", address });
}

// ── List Delhivery Warehouses ──

export async function handleListDelhiveryWarehouses(_req: Request, res: Response) {
  const provider = new DelhiveryProvider();
  const result = await provider.listWarehouses();
  if (!result.success) {
    res.status(502).json({ message: result.error || "Failed to fetch Delhivery warehouses" });
    return;
  }
  res.json({ warehouses: result.warehouses });
}
