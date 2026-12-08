# SearchCraft admin update

The admin uses the supplied reference's dark navigation, Manrope typography, command header, welcome panel, shipment-stage cards, charts, compact tables and login layout, with SearchCraft branding. The Billing overview and all new workflows use the same workspace styling.

The admin now includes shipment drafts, single and CSV bulk booking, seller-specific courier quotes, bulk shipment PDFs, recipients, warehouses, pickup requests, bank recharge reviews, courier brands, staff role presets, operational settings, weight-freeze reviews and evidence, international account reviews/rates, webhook delivery monitoring, and operational Excel reports.

Billing has a dedicated overview linking seller invoices, credit statements, recharges, wallet ledgers, COD remittances and courier bills. Existing accounting, courier reconciliation, support, seller management and pricing remain available.

All seller records follow staff seller assignments. Recharge approval uses a wallet receipt to prevent a repeated or interrupted approval from crediting the wallet twice. Reviewed settings and profiles reject stale edits. Webhook retries are stored in MongoDB, survive process restarts and block private network destinations.

`npm run seed:sample --workspace server` creates an idempotent, connected preview dataset: 192 sample shipments, 12 invoices, wallet ledgers, credit statements, tracking events, recipients, warehouses, support tickets and operations records. Samples have reserved `.invalid` addresses and recognizable `SC-SAMPLE` references. Sample sellers and shipments cannot initiate live courier booking, cancellation, NDR, pickup or manifest actions. Samples are excluded from courier tracking polling and outbound notifications.

The seed preserves real accounts and records. If the original preview seller has no real orders, it receives sample shipments so its existing login also previews the seller panel. Re-running the seed preserves edited samples and does not duplicate wallet credits.

The additive migration is `server/migrations/20261208090000-admin-operations.cjs`. The isolated integration test requires `demo_panel_feature_test`; it refuses to run against the live database. Courier, payment and Meta integrations require the operator's own credentials; international live booking requires its carrier integration.

VPS release tools operate exclusively under `/opt/demo-panel`, use its private PM2 home and compare the existing Nginx configuration hashes after activation. Application and MongoDB backups are retained before the change.
