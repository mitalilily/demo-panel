export { BaseProvider } from "./BaseProvider.js";
export type { ProviderCancellationResult } from "./BaseProvider.js";
export type { ServiceabilityParams, ServiceabilityResult, OrderCreationParams, OrderCreationResult } from "../../types/provider.js";

export { DelhiveryProvider } from "./DelhiveryProvider.js";
export { DelhiveryB2bProvider } from "./DelhiveryB2bProvider.js";
export { XpressbeesProvider } from "./XpressbeesProvider.js";
export { XpressbeesB2bProvider } from "./XpressbeesB2bProvider.js";
export { EkartProvider } from "./EkartProvider.js";
export { ShadowfaxProvider } from "./ShadowfaxProvider.js";
export { ShipexProvider } from "./ShipexProvider.js";
export { AmazonProvider } from "./AmazonProvider.js";
export { FshipProvider } from "./FshipProvider.js";

import { type BaseProvider } from "./BaseProvider.js";
import { DelhiveryProvider } from "./DelhiveryProvider.js";
import { DelhiveryB2bProvider } from "./DelhiveryB2bProvider.js";
import { XpressbeesProvider } from "./XpressbeesProvider.js";
import { XpressbeesB2bProvider } from "./XpressbeesB2bProvider.js";
import { EkartProvider } from "./EkartProvider.js";
import { ShadowfaxProvider } from "./ShadowfaxProvider.js";
import { ShipexProvider } from "./ShipexProvider.js";
import { AmazonProvider } from "./AmazonProvider.js";
import { FshipProvider } from "./FshipProvider.js";

/**
 * Singleton instances keyed by provider slug.
 *
 * Note: `delhivery_b2b` is a separate logical provider from `delhivery`.
 * It's selected by `getProviderForOrder()` when orderType === "B2B" and the
 * courier's serviceProvider is "delhivery". Couriers in the DB still store
 * `serviceProvider: "delhivery"` — the B2B routing is handled at dispatch
 * time, not via a separate Courier row.
 */
const providerInstances: Record<string, BaseProvider> = {
  delhivery: new DelhiveryProvider(),
  delhivery_1kg: new DelhiveryProvider("delhivery_1kg", "Delhivery 1kg"),
  delhivery_surface: new DelhiveryProvider("delhivery_surface", "Delhivery Zonewise"),
  delhivery_express: new DelhiveryProvider("delhivery_express", "Delhivery Express/Air"),
  delhivery_b2b: new DelhiveryB2bProvider(),
  xpressbees: new XpressbeesProvider(),
  xpressbees_1kg: new XpressbeesProvider("xpressbees_1kg", "Xpressbees 1kg"),
  xpressbees_surface: new XpressbeesProvider("xpressbees_surface", "Xpressbees Zonewise"),
  xpressbees_express: new XpressbeesProvider("xpressbees_express", "Xpressbees Express/Air"),
  xpressbees_b2b: new XpressbeesB2bProvider(),
  // Ekart shares one createOrder endpoint for B2C and B2B (auto-routed by
  // weight + mps flag), so there's no separate ekart_b2b instance — the
  // existing EkartProvider handles both flows internally.
  ekart: new EkartProvider(),
  ekart_1kg: new EkartProvider("ekart_1kg", "Ekart 1kg"),
  ekart_surface: new EkartProvider("ekart_surface", "Ekart Zonewise"),
  ekart_express: new EkartProvider("ekart_express", "Ekart Express/Air"),
  shadowfax: new ShadowfaxProvider(),
  shadowfax_1kg: new ShadowfaxProvider("shadowfax_1kg", "Shadowfax 1kg"),
  shadowfax_surface: new ShadowfaxProvider("shadowfax_surface", "Shadowfax Zonewise"),
  shadowfax_express: new ShadowfaxProvider("shadowfax_express", "Shadowfax Express/Air"),
  amazon: new AmazonProvider(),
  amazon_1kg: new AmazonProvider("amazon_1kg", "Amazon Shipping 1kg"),
  amazon_surface: new AmazonProvider("amazon_surface", "Amazon Shipping Zonewise"),
  amazon_express: new AmazonProvider("amazon_express", "Amazon Shipping Express/Air"),
  fship: new FshipProvider(),
  fship_1kg: new FshipProvider("fship_1kg", "F_BD 1kg"),
  fship_surface: new FshipProvider("fship_surface", "F_BD Zonewise"),
  fship_express: new FshipProvider("fship_express", "F_BD Express/Air"),
  shipexindia: new ShipexProvider(),
};

/**
 * Get the appropriate provider instance for an order, accounting for B2B/B2C
 * splits where a single brand has separate APIs (currently: Delhivery).
 *
 * Falls back to the bare slug lookup if no B2B-specific variant exists.
 */
export function getProviderForOrder(
  serviceProvider: string,
  orderType: "B2B" | "B2C",
): BaseProvider | undefined {
  if (orderType === "B2B") {
    const b2bSlug = `${serviceProvider}_b2b`;
    if (providerInstances[b2bSlug]) return providerInstances[b2bSlug];
  }
  return providerInstances[serviceProvider];
}

/** Get a provider instance by slug. Returns undefined for unknown slugs. */
export function getProvider(slug: string): BaseProvider | undefined {
  return providerInstances[slug];
}

/** Get all registered provider instances */
export function getAllProviders(): Record<string, BaseProvider> {
  return providerInstances;
}
