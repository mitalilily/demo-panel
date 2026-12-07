import type { Request, Response } from "express";
import {
  ALL_FIELDS,
  countMatchingOrders,
  streamOrdersAsCsv,
  type ReportFilters,
} from "../services/reports.service.js";
import { PERMISSIONS } from "../config/permissions.js";

/** GET /admin/reports/fields — Return available field definitions */
export async function handleAdminGetReportFields(_req: Request, res: Response) {
  const fields = ALL_FIELDS.map((f) => ({ key: f.key, label: f.label }));
  res.json({ fields });
}

/** POST /admin/reports/generate — Stream a CSV report (global, optional userId filter) */
export async function handleAdminGenerateReport(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.REPORT_GENERATE);
  const { fields, filters: extraFilters, from, to } = req.body as {
    fields: string[];
    from: string;
    to: string;
    filters?: Omit<ReportFilters, "from" | "to">;
  };

  // Reject explicit out-of-scope userId
  if (extraFilters?.userId) scope.assertCanAccessSeller(extraFilters.userId);

  const filters: ReportFilters = {
    ...(extraFilters ?? {}),
    from,
    to,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  };

  await streamOrdersAsCsv({ userId: null, fieldKeys: fields, filters, res });
}

/** GET /admin/reports/preview — Return count of orders matching filters */
export async function handleAdminGetReportPreview(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.REPORT_PREVIEW);
  const { from, to, status, paymentType, orderType, courier, userId } = req.query;

  if (userId) scope.assertCanAccessSeller(userId as string);

  const filters: ReportFilters = {
    from: from as string,
    to: to as string,
    status: status ? (status as string).split(",") : undefined,
    paymentType: paymentType ? (paymentType as string).split(",") : undefined,
    orderType: orderType as string | undefined,
    courier: courier ? (courier as string).split(",") : undefined,
    userId: userId as string | undefined,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  };

  const count = await countMatchingOrders(null, filters);
  res.json({ count });
}
