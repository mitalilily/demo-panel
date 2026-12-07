/** Generate order ID like "ORD-48291" */
export function generateOrderId(): string {
  let num = String(Math.floor(Math.random() * 9) + 1);
  for (let i = 1; i < 5; i++) {
    num += String(Math.floor(Math.random() * 10));
  }
  return `ORD-${num}`;
}

/** Generate 10-digit invoice number like "INV-4829173056" */
export function generateInvoiceNumber(): string {
  let num = String(Math.floor(Math.random() * 9) + 1);
  for (let i = 1; i < 10; i++) {
    num += String(Math.floor(Math.random() * 10));
  }
  return `INV-${num}`;
}

/** Format today's date as YYYY-MM-DD for input[type=date] */
export function getTodayDate(): string {
  return new Date().toISOString().split("T")[0];
}

/** Calculate volumetric weight in kg from dimensions in cm */
export function calcVolumetricWeight(l: number, b: number, h: number): number {
  return (l * b * h) / 5000;
}

/** Calculate chargeable weight with 0.5 kg minimum */
export function calcChargeableWeight(
  actualKg: number,
  volumetricKg: number,
): number {
  return Math.max(actualKg, volumetricKg, 0.5);
}

/** Calculate product subtotal */
export function calcSubtotal(
  products: { unitPrice: number; quantity: number }[],
): number {
  return products.reduce(
    (sum, p) => sum + (p.unitPrice || 0) * (p.quantity || 0),
    0,
  );
}

/** Format currency in INR */
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  }).format(amount);
}
