/**
 * Office Expenses v2: invoice/GST breakdown, accounting classification,
 * payments, approval status and cost centers on `expenses`.
 *
 * Structural impact of up():
 *   - Every expense without a `status` is treated as an already-booked bill:
 *       status: "posted", accountingType: "operating_expense",
 *       accountingPeriod: month of `date`,
 *       enteredAmount = amount (GST-exclusive), gstType "intra" with
 *       gstAmount split evenly into cgst/sgst, no other charges/discount/TDS,
 *       itcEligible false so bookedAmount = totalAmount (same P&L as before),
 *       one payment of totalAmount on `date` using the old `paymentMode`,
 *       paymentStatus "paid", approvedAt = createdAt.
 *     `paymentMode` is removed (it now lives on the payment). `amount`,
 *     `gstPercent`, `gstAmount`, `totalAmount` and `approvedBy` keep their
 *     values and meaning.
 *   - Creates `cost_centers` with Surat and Noida (skipped if they exist).
 *
 * down() puts `paymentMode` back from the first payment, removes every field
 * added here (including each expense's cost center link), and deletes the
 * seeded Surat and Noida cost centers.
 * Expenses created after up() with no payment fall back to "online".
 */

const { ObjectId } = require("mongodb");

const EXPENSES = "demo_panel_expenses";
const COST_CENTERS = "demo_panel_cost_centers";
const SEEDED_COST_CENTERS = [
  { name: "Surat", location: "Surat, Gujarat" },
  { name: "Noida", location: "Noida, Uttar Pradesh" },
];

const ADDED_FIELDS = [
  "accountingPeriod",
  "costCenter",
  "officeLocation",
  "invoiceNumber",
  "invoiceDate",
  "vendorGstin",
  "gstInclusive",
  "enteredAmount",
  "gstType",
  "cgst",
  "sgst",
  "igst",
  "otherCharges",
  "discount",
  "itcEligible",
  "tdsApplicable",
  "tdsSection",
  "tdsPercent",
  "tdsAmount",
  "accountingType",
  "bookedAmount",
  "payments",
  "paidAmount",
  "unpaidAmount",
  "paymentStatus",
  "documents",
  "status",
  "submittedAt",
  "approvedById",
  "approvedAt",
  "approvalComment",
];

const round2 = (n) => Math.round(n * 100) / 100;

module.exports = {
  async up(db) {
    // ── Cost centers ──
    const now = new Date();
    for (const cc of SEEDED_COST_CENTERS) {
      await db.collection(COST_CENTERS).updateOne(
        { nameKey: cc.name.toLowerCase() },
        {
          $setOnInsert: {
            name: cc.name,
            nameKey: cc.name.toLowerCase(),
            location: cc.location,
            description: "",
            isActive: true,
            createdBy: null,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );
    }
    await db.collection(COST_CENTERS).createIndex({ nameKey: 1 }, { unique: true });

    // ── Expenses ──
    const exists = await db.listCollections({ name: EXPENSES }).hasNext();
    if (!exists) return;

    const cursor = db.collection(EXPENSES).find({ status: { $exists: false } });
    let updated = 0;
    for await (const e of cursor) {
      const gstAmount = round2(e.gstAmount || 0);
      const cgst = round2(gstAmount / 2);
      const date = e.date instanceof Date ? e.date : new Date(e.date);

      await db.collection(EXPENSES).updateOne(
        { _id: e._id },
        {
          $set: {
            accountingPeriod: date.toISOString().slice(0, 7),
            costCenter: null,
            officeLocation: "",
            invoiceNumber: "",
            invoiceDate: null,
            vendorGstin: "",
            gstInclusive: false,
            enteredAmount: e.amount,
            gstType: "intra",
            cgst,
            sgst: round2(gstAmount - cgst),
            igst: 0,
            otherCharges: 0,
            discount: 0,
            itcEligible: false,
            tdsApplicable: false,
            tdsSection: "",
            tdsPercent: 0,
            tdsAmount: 0,
            accountingType: "operating_expense",
            bookedAmount: e.totalAmount,
            payments: [
              {
                _id: new ObjectId(),
                amount: e.totalAmount,
                mode: e.paymentMode === "cash" ? "cash" : "online",
                sourceAccount: "",
                date,
                utr: "",
                reconciled: false,
              },
            ],
            paidAmount: e.totalAmount,
            unpaidAmount: 0,
            paymentStatus: "paid",
            documents: [],
            status: "posted",
            submittedAt: e.createdAt || null,
            approvedById: null,
            approvedAt: e.createdAt || null,
            approvalComment: "",
          },
          $unset: { paymentMode: "" },
        },
      );
      updated++;
    }

    await db.collection(EXPENSES).createIndex({ status: 1, accountingPeriod: 1 });
    await db.collection(EXPENSES).createIndex({ vendorGstin: 1, invoiceNumber: 1 });

    console.log(`[migration] ${EXPENSES}: converted ${updated} expense(s) to posted + paid`);
  },

  async down(db) {
    const exists = await db.listCollections({ name: EXPENSES }).hasNext();
    if (exists) {
      const cursor = db.collection(EXPENSES).find({ status: { $exists: true } });
      let reverted = 0;
      for await (const e of cursor) {
        const unset = Object.fromEntries(ADDED_FIELDS.map((f) => [f, ""]));
        await db.collection(EXPENSES).updateOne(
          { _id: e._id },
          { $set: { paymentMode: e.payments?.[0]?.mode === "cash" ? "cash" : "online" }, $unset: unset },
        );
        reverted++;
      }
      await db.collection(EXPENSES).dropIndex("status_1_accountingPeriod_1").catch(() => {});
      await db.collection(EXPENSES).dropIndex("vendorGstin_1_invoiceNumber_1").catch(() => {});
      console.log(`[migration] ${EXPENSES}: reverted ${reverted} expense(s)`);
    }

    const ccExists = await db.listCollections({ name: COST_CENTERS }).hasNext();
    if (ccExists) {
      const result = await db
        .collection(COST_CENTERS)
        .deleteMany({ nameKey: { $in: SEEDED_COST_CENTERS.map((c) => c.name.toLowerCase()) } });
      console.log(`[migration] ${COST_CENTERS}: removed ${result.deletedCount} seeded cost center(s)`);
    }
  },
};
