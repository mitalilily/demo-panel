import { Router, type Request, type Response } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireSuperadminAuth } from "../middleware/auth.js";
import { NimbusPostClient } from "../services/nimbuspost.js";

const router = Router();
const client = new NimbusPostClient();
router.use(requireSuperadminAuth);

router.all("/*", asyncHandler(async (req: Request, res: Response) => {
  const response = await client.request(
    req.method as "GET" | "POST" | "PATCH" | "DELETE",
    req.path,
    req.query as Record<string, unknown>,
    req.method === "GET" || req.method === "DELETE" ? undefined : req.body,
  );
  for (const header of ["x-ratelimit-remaining", "x-ratelimit-reset", "retry-after"]) {
    const value = response.headers[header];
    if (value !== undefined) res.setHeader(header, String(value));
  }
  res.status(response.status).send(response.data);
}));

export default router;
