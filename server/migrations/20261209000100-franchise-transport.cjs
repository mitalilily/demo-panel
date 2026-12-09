// Add only the new portal collections and indexes; existing collections are untouched.
const indexes = {
  demo_panel_franchise_applications: [
    [{ reference: 1 }, { unique: true }],
    [{ status: 1, createdAt: -1 }, {}],
  ],
  demo_panel_franchise_partners: [
    [{ code: 1 }, { unique: true }],
    [{ applicationId: 1 }, { unique: true }],
    [{ email: 1 }, { unique: true }],
    [{ status: 1 }, {}],
  ],
  demo_panel_franchise_documents: [
    [{ key: 1 }, { unique: true }],
    [{ partnerId: 1, createdAt: -1 }, {}],
  ],
  demo_panel_franchise_sessions: [
    [{ tokenHash: 1 }, { unique: true }],
    [{ expiresAt: 1 }, { expireAfterSeconds: 0 }],
    [{ partnerId: 1 }, {}],
  ],
  demo_panel_franchise_commissions: [
    [{ reference: 1 }, { unique: true }],
    [{ partnerId: 1, bookedAt: -1 }, {}],
    [{ partnerId: 1, state: 1, settlementId: 1 }, {}],
  ],
  demo_panel_franchise_settlements: [
    [{ reference: 1 }, { unique: true }],
    [{ partnerId: 1, createdAt: -1 }, {}],
    [
      { paymentReference: 1 },
      {
        unique: true,
        partialFilterExpression: { paymentReference: { $type: "string" } },
      },
    ],
  ],
  demo_panel_franchise_events: [[{ partnerId: 1, createdAt: -1 }, {}]],
  demo_panel_franchise_locks: [],
  demo_panel_franchise_support: [
    [{ reference: 1 }, { unique: true }],
    [{ partnerId: 1, updatedAt: -1 }, {}],
  ],
  demo_panel_transport_bookings: [
    [{ reference: 1 }, { unique: true }],
    [{ userId: 1, kind: 1, createdAt: -1 }, {}],
    [{ kind: 1, status: 1, createdAt: -1 }, {}],
    [
      { userId: 1, requestKey: 1 },
      {
        unique: true,
        partialFilterExpression: { requestKey: { $type: "string" } },
      },
    ],
  ],
};
module.exports = {
  async up(db) {
    for (const [name, entries] of Object.entries(indexes)) {
      if (!(await db.listCollections({ name }).hasNext()))
        await db.createCollection(name);
      for (const [key, options] of entries)
        await db.collection(name).createIndex(key, options);
    }
  },
  async down() {
    throw new Error(
      "Franchise records must be retained. Roll back the application without dropping financial data.",
    );
  },
};
