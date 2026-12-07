import { registerCron } from "./index.js";
import { generateMonthlyInvoices, MONTHLY_INVOICE_HOUR } from "../services/billingInvoice.js";
import logger from "../config/logger.js";

const TAG = "[InvoiceCron]";

registerCron({
  name: "invoice-generation",
  // 11:00 IST on the 1st — invoices the previous calendar month; orders from the 1st itself are not included
  schedule: `0 ${MONTHLY_INVOICE_HOUR} 1 * *`,
  handler: async () => {
    const result = await generateMonthlyInvoices();
    logger.info(
      `${TAG} generated=${result.invoices.length} skipped=${result.skipped} errors=${result.errors.length}`,
    );
  },
});
