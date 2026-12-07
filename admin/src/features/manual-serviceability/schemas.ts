import { z } from "zod";

// ── Create Order ──

const productSchema = z.object({
  name: z.string().min(1, "Product name is required"),
  unitPrice: z.number().min(0),
  quantity: z.number().min(1),
  description: z.string().optional(),
  taxRate: z.number().min(0).max(100).optional(),
  hsn: z.string().optional(),
});

const invoiceSchema = z.object({
  invoiceNumber: z.string(),
  invoiceDate: z.string(),
  invoiceValue: z.number().min(0),
  ebnNumber: z.string().optional(),
});

export const orderFormSchema = z.object({
  // Order setup
  orderType: z.enum(["B2C", "B2B"]),
  paymentType: z.enum(["prepaid", "cod"]),
  userId: z.string().min(1, "Select a user"),
  pickupAddressId: z.string().min(1, "Select a pickup address"),
  // B2B fields
  companyName: z.string().optional(),
  gstin: z.string().optional(),
  invoices: z.array(invoiceSchema),
  // Delivery address
  contactName: z.string().min(1, "Contact name is required"),
  phone: z.string().regex(/^\d{10}$/, "Phone must be 10 digits"),
  email: z.string().optional(),
  addressLine1: z.string().min(1, "Address is required"),
  addressLine2: z.string().optional(),
  city: z.string().min(1, "City is required"),
  state: z.string().min(1, "State is required"),
  pincode: z.string().regex(/^\d{6}$/, "Pincode must be 6 digits"),
  // Package
  weight: z.number().min(1),
  length: z.number().min(1),
  breadth: z.number().min(1),
  height: z.number().min(1),
  // Payment
  orderAmount: z.number().min(0),
  codAmount: z.number().min(0).optional(),
  manualRateOverride: z.number().min(0).optional(),
  transactionFee: z.number().min(0).optional(),
  discount: z.number().min(0).optional(),
  prepaidAmount: z.number().min(0).optional(),
  // Pickup schedule
  preferredPickupDate: z.string().min(1, "Pickup date is required"),
  preferredPickupTime: z.string().min(1, "Pickup time is required"),
  // Products
  products: z.array(productSchema).min(1),
});

export type OrderFormValues = z.infer<typeof orderFormSchema>;

const TODAY = new Date().toISOString().slice(0, 10);

export const ORDER_DEFAULTS: OrderFormValues = {
  orderType: "B2C",
  paymentType: "prepaid",
  userId: "",
  pickupAddressId: "",
  companyName: "",
  gstin: "",
  invoices: [{ invoiceNumber: "", invoiceDate: TODAY, invoiceValue: 0, ebnNumber: "" }],
  contactName: "",
  phone: "",
  email: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  pincode: "",
  preferredPickupDate: TODAY,
  preferredPickupTime: "10:00 AM",
  weight: 500,
  length: 10,
  breadth: 10,
  height: 10,
  orderAmount: 0,
  codAmount: 0,
  manualRateOverride: undefined,
  transactionFee: 0,
  discount: 0,
  prepaidAmount: 0,
  products: [{ name: "", unitPrice: 0, quantity: 1, description: "", taxRate: 0, hsn: "" }],
};
