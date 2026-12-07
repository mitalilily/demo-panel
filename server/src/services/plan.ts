import { Plan } from "../models/Plan.js";
import { AppError } from "../utils/AppError.js";
import type { Pagination } from "../types/index.js";

export class PlanError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "PlanError";
  }
}

const DEFAULT_PLANS = [
  { name: "Basic", slug: "basic", description: "Default plan for all users", sortOrder: 0, isDefault: true },
  { name: "Gold", slug: "gold", description: "Gold tier pricing", sortOrder: 1 },
  { name: "Platinum", slug: "platinum", description: "Platinum tier pricing", sortOrder: 2 },
  { name: "Diamond", slug: "diamond", description: "Diamond tier pricing", sortOrder: 3 },
  // Sellers on this plan are rated from their own SellerB2cPricing rows (see services/sellerPricing.ts).
  { name: "Custom", slug: "custom", description: "Per-seller pricing set by admin", sortOrder: 4 },
];

export async function seedPlans() {
  for (const plan of DEFAULT_PLANS) {
    await Plan.findOneAndUpdate(
      { slug: plan.slug },
      { $setOnInsert: plan },
      { upsert: true },
    );
  }
}

export async function listPlans(opts?: {
  page?: number;
  limit?: number;
  isActive?: boolean;
}) {
  const page = opts?.page ?? 1;
  const limit = opts?.limit ?? 50;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (opts?.isActive !== undefined) filter.isActive = opts.isActive;

  const [total, plans] = await Promise.all([
    Plan.countDocuments(filter),
    Plan.find(filter)
      .sort({ sortOrder: 1 })
      .skip(skip)
      .limit(limit)
      .select("-__v"),
  ]);

  return {
    plans,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    } as Pagination,
  };
}

export async function getPlanBySlug(slug: string) {
  const plan = await Plan.findOne({ slug }).select("-__v");
  if (!plan) throw new PlanError(404, "Plan not found");
  return plan;
}

export async function createPlan(data: {
  name: string;
  slug: string;
  description?: string;
  sortOrder?: number;
}) {
  try {
    const plan = await Plan.create({
      name: data.name,
      slug: data.slug,
      description: data.description ?? "",
      sortOrder: data.sortOrder ?? 0,
    });
    return plan;
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code: number }).code === 11000
    ) {
      throw new PlanError(409, "A plan with this slug already exists");
    }
    throw err;
  }
}

export async function updatePlan(
  id: string,
  data: {
    name?: string;
    description?: string;
    sortOrder?: number;
    isDefault?: boolean;
  },
) {
  const plan = await Plan.findById(id);
  if (!plan) throw new PlanError(404, "Plan not found");

  if (data.name !== undefined) plan.name = data.name;
  if (data.description !== undefined) plan.description = data.description;
  if (data.sortOrder !== undefined) plan.sortOrder = data.sortOrder;

  if (data.isDefault === true) {
    await Plan.updateMany({ _id: { $ne: plan._id } }, { isDefault: false });
    plan.isDefault = true;
  }

  await plan.save();
  return plan;
}

export async function deletePlan(id: string) {
  const plan = await Plan.findById(id);
  if (!plan) throw new PlanError(404, "Plan not found");

  if (plan.isDefault) {
    throw new PlanError(400, "Cannot delete the default plan");
  }

  // Check if any users are on this plan
  const { User } = await import("../models/User.js");
  const usersOnPlan = await User.countDocuments({ plan: plan.slug });
  if (usersOnPlan > 0) {
    throw new PlanError(
      400,
      `Cannot delete plan — ${usersOnPlan} user(s) are currently on this plan`,
    );
  }

  await Plan.findByIdAndDelete(id);
}

export async function togglePlanActive(id: string) {
  const plan = await Plan.findById(id);
  if (!plan) throw new PlanError(404, "Plan not found");

  if (plan.isDefault && plan.isActive) {
    throw new PlanError(400, "Cannot deactivate the default plan");
  }

  plan.isActive = !plan.isActive;
  await plan.save();
  return plan;
}
