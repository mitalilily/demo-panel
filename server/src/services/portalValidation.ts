import mongoose from "mongoose";
import { AppError } from "../utils/AppError.js";
export function id(value: unknown) {
  if (typeof value !== "string" || !/^[a-f\d]{24}$/i.test(value))
    throw new AppError(400, "Invalid record reference");
  return new mongoose.Types.ObjectId(value);
}
export function text(value: unknown, name: string, max = 200, required = true) {
  if (typeof value !== "string") {
    if (!required && value == null) return "";
    throw new AppError(400, name + " is required");
  }
  const result = value.trim();
  if ((required && !result) || result.length > max)
    throw new AppError(400, name + " is invalid");
  return result;
}
export function number(value: unknown, name: string, min = 0, max = 100000000) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    throw new AppError(400, name + " is invalid");
  return value;
}
export function paise(value: unknown, name: string, min = 0) {
  const n = number(value, name, min, 100000000);
  return Math.round(n * 100);
}
export function email(value: unknown) {
  const v = text(value, "Email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))
    throw new AppError(400, "Enter a valid email address");
  return v;
}
export function phone(value: unknown) {
  const v = text(value, "Phone", 24);
  if (!/^\+?[\d ()-]{7,24}$/.test(v))
    throw new AppError(400, "Enter a valid phone number");
  return v;
}
export function date(value: unknown, name: string) {
  const v = text(value, name, 40);
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new AppError(400, name + " is invalid");
  return d;
}
export function list(query: any) {
  const page = Math.max(1, Math.min(100000, Number(query.page) || 1));
  const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
  const search =
    typeof query.search === "string" ? query.search.trim().slice(0, 100) : "";
  return {
    page: Math.floor(page),
    limit: Math.floor(limit),
    skip: (Math.floor(page) - 1) * Math.floor(limit),
    search: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  };
}
export const normalize = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
export function fileType(file: Express.Multer.File) {
  const bytes = file.buffer;
  if (bytes.subarray(0, 5).toString() === "%PDF-")
    return { mime: "application/pdf", ext: "pdf" };
  if (
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return { mime: "image/png", ext: "png" };
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return { mime: "image/jpeg", ext: "jpg" };
  throw new AppError(400, "Upload a PDF, PNG or JPEG file");
}
