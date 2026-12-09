import crypto from "node:crypto";
import jwt, { type JwtPayload } from "jsonwebtoken";
import bcrypt from "bcrypt";
import type { Request, Response, NextFunction } from "express";
import { FranchisePartner, FranchiseSession } from "../models/Franchise.js";
import { AppError } from "../utils/AppError.js";

export const FRANCHISE_COOKIE = "demo_panel_franchise_rt";
const audience = "searchcraft-franchise";
const digest = (value: string) =>
  crypto.createHash("sha256").update(value).digest("hex");
function secret() {
  if (!process.env.JWT_SECRET)
    throw new AppError(500, "Authentication is unavailable");
  return process.env.JWT_SECRET;
}
export function franchiseCookie(res: Response, token: string) {
  res.cookie(FRANCHISE_COOKIE, token, {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === "true",
    sameSite: "lax",
    path: "/api/franchise/auth",
    maxAge: 7 * 86400000,
  });
}
export function clearFranchiseCookie(res: Response) {
  res.clearCookie(FRANCHISE_COOKIE, {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === "true",
    sameSite: "lax",
    path: "/api/franchise/auth",
  });
}
export function safePartner(partner: any, includeBank = false) {
  const result = partner.toObject ? partner.toObject() : { ...partner };
  delete result.passwordHash;
  delete result.tokenVersion;
  delete result.statementLock;
  delete result.notes;
  if (result.bank && !includeBank) {
    result.bank = {
      ...result.bank,
      accountLast4: result.bank.accountNumber?.slice(-4),
    };
    delete result.bank.accountNumber;
  }
  return result;
}
export async function franchiseTokenPair(partner: any) {
  const refreshToken = crypto.randomBytes(32).toString("hex");
  await FranchiseSession.create({
    tokenHash: digest(refreshToken),
    partnerId: partner._id,
    tokenVersion: partner.tokenVersion,
    expiresAt: new Date(Date.now() + 7 * 86400000),
  });
  const accessToken = jwt.sign(
    { role: "franchise", version: partner.tokenVersion },
    secret(),
    {
      subject: String(partner._id),
      audience,
      expiresIn: "15m",
      algorithm: "HS256",
    },
  );
  return { accessToken, refreshToken, partner: safePartner(partner) };
}
export async function franchiseLogin(email: string, password: string) {
  const partner = await FranchisePartner.findOne({
    email: email.trim().toLowerCase(),
  }).select("+passwordHash");
  // A dummy comparison keeps missing-account and wrong-password work comparable.
  const hash =
    partner?.passwordHash ||
    "$2b$12$PhUa9in0Og0TPQ1VEjJ82.5Y0OIkJgGfcxh4IuSmUEfza5NinH.1u";
  const valid = await bcrypt.compare(password, hash);
  if (!partner || !valid)
    throw new AppError(401, "Email or password is incorrect");
  if (partner.status !== "active")
    throw new AppError(
      403,
      "Your franchise access is not active. Contact your SearchCraft administrator.",
    );
  partner.lastLoginAt = new Date();
  await partner.save();
  return franchiseTokenPair(partner);
}
export async function franchiseRefresh(token: string) {
  if (!token) throw new AppError(401, "Sign in to continue");
  // Consume a refresh token atomically, so two requests cannot reuse it.
  const session = await FranchiseSession.findOneAndDelete({
    tokenHash: digest(token),
    expiresAt: { $gt: new Date() },
  });
  if (!session)
    throw new AppError(401, "Your session has expired. Sign in again.");
  const partner = await FranchisePartner.findById(session.partnerId);
  if (
    !partner ||
    partner.status !== "active" ||
    partner.tokenVersion !== session.tokenVersion
  )
    throw new AppError(401, "Your session has expired. Sign in again.");
  return franchiseTokenPair(partner);
}
export async function franchiseLogout(token: string) {
  if (token) await FranchiseSession.deleteOne({ tokenHash: digest(token) });
}
export async function requireFranchise(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const token = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : "";
    if (!token) throw new AppError(401, "Sign in to continue");
    let payload: JwtPayload;
    try {
      payload = jwt.verify(token, secret(), {
        audience,
        algorithms: ["HS256"],
      }) as JwtPayload;
    } catch {
      throw new AppError(401, "Your session has expired. Sign in again.");
    }
    if (payload.role !== "franchise" || !payload.sub)
      throw new AppError(403, "Franchise access is required");
    const partner = await FranchisePartner.findById(payload.sub).select(
      "status tokenVersion",
    );
    if (
      !partner ||
      partner.status !== "active" ||
      partner.tokenVersion !== payload.version
    )
      throw new AppError(401, "Your franchise session is no longer active");
    req.franchiseId = String(partner._id);
    res.setHeader("Cache-Control", "no-store");
    next();
  } catch (error) {
    const err =
      error instanceof AppError
        ? error
        : new AppError(401, "Sign in to continue");
    res.status(err.status).json({ error: err.message });
  }
}
