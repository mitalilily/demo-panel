import type { Request, Response } from "express";
import {
  getGstFilingDetails,
  getGstFilingFrequency,
  getHsnCodeDetails,
  verifyActiveGst,
} from "../services/gstVerification.js";

type AppyflowMethod = "GET" | "POST";

function requestMethod(req: Request): AppyflowMethod {
  return req.method === "POST" ? "POST" : "GET";
}

function getParam(req: Request, key: string): string {
  return String(req.method === "POST" ? req.body[key] : req.query[key]);
}

export async function handleVerifyGst(req: Request, res: Response) {
  const { result, verification } = await verifyActiveGst(
    getParam(req, "gstNo"),
    requestMethod(req),
  );
  res.json({ success: true, result, verification });
}

export async function handleGstFilingDetails(req: Request, res: Response) {
  const result = await getGstFilingDetails(
    getParam(req, "gstNo"),
    getParam(req, "year"),
    requestMethod(req),
  );
  res.json({ success: true, result });
}

export async function handleGstFilingFrequency(req: Request, res: Response) {
  const result = await getGstFilingFrequency(
    getParam(req, "gstNo"),
    getParam(req, "year"),
    requestMethod(req),
  );
  res.json({ success: true, result });
}

export async function handleHsnCodeDetails(req: Request, res: Response) {
  const result = await getHsnCodeDetails(getParam(req, "hsnCode"), requestMethod(req));
  res.json({ success: true, result });
}
