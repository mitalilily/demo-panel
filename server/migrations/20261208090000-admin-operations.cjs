/** Additive admin operations migration. Re-running preserves every existing record. */
module.exports = {
  async up(db) {
    const definitions = {
      demo_panel_recipients: [
        [{ userId: 1 }, {}],
        [{ userId: 1, createdAt: -1 }, {}],
      ],
      demo_panel_pickup_requests: [
        [{ userId: 1 }, {}],
        [{ userId: 1, createdAt: -1 }, {}],
      ],
      demo_panel_contact_enquiries: [[{ status: 1, createdAt: -1 }, {}]],
      demo_panel_recharge_requests: [
        [{ userId: 1 }, {}],
        [{ status: 1 }, {}],
        [{ reference: 1 }, { unique: true }],
        [{ userId: 1, createdAt: -1 }, {}],
      ],
      demo_panel_operational_settings: [[{ kind: 1 }, { unique: true }]],
      demo_panel_courier_brands: [[{ slug: 1 }, { unique: true }]],
      demo_panel_shipment_drafts: [
        [{ userId: 1 }, {}],
        [{ userId: 1, createdAt: -1 }, {}],
      ],
      demo_panel_weight_freezes: [
        [{ userId: 1 }, {}],
        [{ userId: 1, sku: 1 }, { unique: true }],
      ],
      demo_panel_operation_documents: [
        [{ userId: 1 }, {}],
        [{ recordId: 1 }, {}],
        [{ key: 1 }, { unique: true }],
      ],
      demo_panel_international_accounts: [[{ userId: 1 }, { unique: true }]],
    };
    const existing = new Set(
      (await db.listCollections({}, { nameOnly: true }).toArray()).map(
        (row) => row.name,
      ),
    );
    for (const [collection, indexes] of Object.entries(definitions)) {
      if (!existing.has(collection)) await db.createCollection(collection);
      for (const [key, options] of indexes)
        await db.collection(collection).createIndex(key, options);
    }
    await db.collection("demo_panel_couriers").createIndex({ brandId: 1 });
    await db
      .collection("demo_panel_webhook_deliveries")
      .createIndex(
        { redeliveryOf: 1 },
        {
          unique: true,
          partialFilterExpression: { redeliveryOf: { $type: "objectId" } },
        },
      );
    const providers = await db
      .collection("demo_panel_couriers")
      .distinct("serviceProvider");
    for (const provider of providers) {
      const slug = String(provider).replace(/[^a-z0-9]+/g, "-");
      const now = new Date();
      await db
        .collection("demo_panel_courier_brands")
        .updateOne(
          { slug },
          {
            $setOnInsert: {
              name: String(provider).replace(/_/g, " "),
              isActive: true,
              logoUrl: "",
              createdAt: now,
              updatedAt: now,
            },
          },
          { upsert: true },
        );
      const brand = await db
        .collection("demo_panel_courier_brands")
        .findOne({ slug });
      await db
        .collection("demo_panel_couriers")
        .updateMany(
          { serviceProvider: provider, brandId: { $in: [null] } },
          { $set: { brandId: brand._id } },
        );
    }
  },
  async down() {
    throw new Error(
      "This migration contains operational and financial records. Restore the reviewed Demo Panel backup for rollback; collections are never dropped automatically.",
    );
  },
};
