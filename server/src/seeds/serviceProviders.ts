import dotenv from "dotenv";
import mongoose from "mongoose";
import { ServiceProvider } from "../models/ServiceProvider.js";
import logger from "../config/logger.js";

dotenv.config();

function logoDataUri(label: string, bg: string, fg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="24" fill="${bg}"/><text x="48" y="57" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="30" font-weight="800" fill="${fg}">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const serviceProviders = [
  {
    serviceProvider: "amazon",
    displayName: "Amazon Shipping 500g",
    description: "Amazon Shipping v2 SP-API integration.",
    logoUrl: logoDataUri("A", "#ff9900", "#111827"),
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          {
            key: "lwaClientId",
            label: "LWA Client ID",
            type: "text" as const,
            required: true,
          },
          {
            key: "lwaClientSecret",
            label: "LWA Client Secret",
            type: "password" as const,
            required: true,
          },
        ],
        description:
          "Amazon Shipping uses Login With Amazon credentials. The production refresh token and shipping business settings remain deployment secrets; this card stores only the LWA client identifier and client secret.",
        values: {},
      },
      b2b: {
        fields: [],
        description: "B2B credentials are not configured for this B2C courier card.",
        values: {},
        sameAsB2c: false,
      },
    },
  },
  {
    serviceProvider: "fship",
    displayName: "F_BD 500g",
    description: "F_BD forward shipment aggregator integration.",
    logoUrl: logoDataUri("FS", "#0f766e", "#ffffff"),
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          {
            key: "signature",
            label: "Security Token / Signature",
            type: "password" as const,
            required: true,
          },
        ],
        description: "Fship APIs are authorized with the signature header using the security token key supplied by Fship.",
        values: {},
      },
      b2b: {
        fields: [],
        description: "B2B credentials are not configured for this B2C courier card.",
        values: {},
        sameAsB2c: false,
      },
    },
  },
  {
    serviceProvider: "delhivery",
    displayName: "Delhivery 500g",
    description: "Delhivery B2C logistics integration.",
    logoUrl: logoDataUri("D", "#e31e24", "#ffffff"),
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          {
            key: "accessToken",
            label: "Production API Token",
            type: "password" as const,
            required: true,
          },
        ],
        description: "Delhivery B2C requires the production API token. Requests are authorized as Authorization: Token <token>.",
        values: {},
      },
      b2b: {
        fields: [],
        description: "B2B credentials are not configured for this B2C courier card.",
        values: {},
        sameAsB2c: false,
      },
    },
  },
  {
    serviceProvider: "ekart",
    displayName: "Ekart 500g",
    description: "Ekart B2C logistics integration.",
    logoUrl: logoDataUri("E", "#2874f0", "#ffffff"),
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          {
            key: "clientId",
            label: "Client ID",
            type: "text" as const,
            required: true,
          },
          {
            key: "username",
            label: "Username",
            type: "text" as const,
            required: true,
          },
          {
            key: "password",
            label: "Password",
            type: "password" as const,
            required: true,
          },
        ],
        description: "Ekart B2C uses client ID, username, and password to fetch a Bearer access token.",
        values: {},
      },
      b2b: {
        fields: [],
        description: "B2B credentials are not configured for this B2C courier card.",
        values: {},
        sameAsB2c: false,
      },
    },
  },
  {
    serviceProvider: "ekart_1kg",
    displayName: "Ekart 1kg",
    description: "Ekart B2C account dedicated to 1kg shipments.",
    logoUrl: logoDataUri("E", "#2874f0", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          {
            key: "clientId",
            label: "Client ID",
            type: "text" as const,
            required: true,
          },
          {
            key: "username",
            label: "Username",
            type: "text" as const,
            required: true,
          },
          {
            key: "password",
            label: "Password",
            type: "password" as const,
            required: true,
          },
        ],
        description: "Ekart 1kg uses client ID, username, and password to fetch a Bearer access token.",
        values: {},
      },
      b2b: {
        fields: [],
        description: "B2B credentials are not configured for this B2C courier card.",
        values: {},
        sameAsB2c: false,
      },
    },
  },
  {
    serviceProvider: "ekart_surface",
    displayName: "Ekart Zonewise",
    description: "Ekart B2C account dedicated to zonewise shipments.",
    logoUrl: logoDataUri("E", "#2874f0", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "clientId", label: "Client ID", type: "text" as const, required: true },
          { key: "username", label: "Username", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "Ekart Zonewise uses client ID, username, and password to fetch a Bearer access token.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "ekart_express",
    displayName: "Ekart Express/Air",
    description: "Ekart B2C account dedicated to express/air shipments.",
    logoUrl: logoDataUri("E", "#2874f0", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "clientId", label: "Client ID", type: "text" as const, required: true },
          { key: "username", label: "Username", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "Ekart Express uses client ID, username, and password to fetch a Bearer access token.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "shadowfax",
    displayName: "Shadowfax 500g",
    description: "Shadowfax B2C forward and reverse pickup logistics integration.",
    logoUrl: logoDataUri("SFX", "#5f2eea", "#ffffff"),
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          {
            key: "token",
            label: "API Token",
            type: "password" as const,
            required: true,
          },
        ],
        description: "Shadowfax B2C forward and reverse APIs require token authorization as Authorization: Token <token>.",
        values: {},
      },
      b2b: {
        fields: [],
        description: "B2B credentials are not configured for this B2C courier card.",
        values: {},
        sameAsB2c: false,
      },
    },
  },
  {
    serviceProvider: "shadowfax_1kg",
    displayName: "Shadowfax 1kg",
    description: "Shadowfax B2C account dedicated to 1kg shipments.",
    logoUrl: logoDataUri("SFX", "#5f2eea", "#ffffff"),
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [{ key: "token", label: "API Token", type: "password" as const, required: true }],
        description: "Shadowfax 1kg uses token authorization as Authorization: Token <token>.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "shadowfax_surface",
    displayName: "Shadowfax Zonewise",
    description: "Shadowfax B2C account dedicated to zonewise shipments.",
    logoUrl: logoDataUri("SFX", "#5f2eea", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [{ key: "token", label: "API Token", type: "password" as const, required: true }],
        description: "Shadowfax Zonewise uses token authorization as Authorization: Token <token>.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "shadowfax_express",
    displayName: "Shadowfax Express/Air",
    description: "Shadowfax B2C account dedicated to express/air shipments.",
    logoUrl: logoDataUri("SFX", "#5f2eea", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [{ key: "token", label: "API Token", type: "password" as const, required: true }],
        description: "Shadowfax Express uses token authorization as Authorization: Token <token>.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "delhivery_1kg",
    displayName: "Delhivery 1kg",
    description: "Delhivery B2C account dedicated to 1kg shipments.",
    logoUrl: logoDataUri("D", "#e31e24", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [{ key: "accessToken", label: "Production API Token", type: "password" as const, required: true }],
        description: "Delhivery 1kg requires the production API token. Requests are authorized as Authorization: Token <token>.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "delhivery_surface",
    displayName: "Delhivery Zonewise",
    description: "Delhivery B2C account dedicated to zonewise shipments.",
    logoUrl: logoDataUri("D", "#e31e24", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [{ key: "accessToken", label: "Production API Token", type: "password" as const, required: true }],
        description: "Delhivery Zonewise requires the production API token. Requests are authorized as Authorization: Token <token>.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "delhivery_express",
    displayName: "Delhivery Express/Air",
    description: "Delhivery B2C account dedicated to express/air shipments.",
    logoUrl: logoDataUri("D", "#e31e24", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [{ key: "accessToken", label: "Production API Token", type: "password" as const, required: true }],
        description: "Delhivery Express requires the production API token. Requests are authorized as Authorization: Token <token>.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "amazon_1kg",
    displayName: "Amazon Shipping 1kg",
    description: "Amazon Shipping account dedicated to 1kg shipments.",
    logoUrl: logoDataUri("A", "#ff9900", "#111827"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "lwaClientId", label: "LWA Client ID", type: "text" as const, required: true },
          { key: "lwaClientSecret", label: "LWA Client Secret", type: "password" as const, required: true },
        ],
        description: "Amazon Shipping 1kg uses Login With Amazon credentials.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "amazon_surface",
    displayName: "Amazon Shipping Zonewise",
    description: "Amazon Shipping account dedicated to zonewise shipments.",
    logoUrl: logoDataUri("A", "#ff9900", "#111827"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "lwaClientId", label: "LWA Client ID", type: "text" as const, required: true },
          { key: "lwaClientSecret", label: "LWA Client Secret", type: "password" as const, required: true },
        ],
        description: "Amazon Shipping Zonewise uses Login With Amazon credentials.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "amazon_express",
    displayName: "Amazon Shipping Express/Air",
    description: "Amazon Shipping account dedicated to express/air shipments.",
    logoUrl: logoDataUri("A", "#ff9900", "#111827"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "lwaClientId", label: "LWA Client ID", type: "text" as const, required: true },
          { key: "lwaClientSecret", label: "LWA Client Secret", type: "password" as const, required: true },
        ],
        description: "Amazon Shipping Express uses Login With Amazon credentials.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "fship_1kg",
    displayName: "F_BD 1kg",
    description: "F_BD account dedicated to 1kg shipments.",
    logoUrl: logoDataUri("FS", "#0f766e", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [{ key: "signature", label: "Security Token / Signature", type: "password" as const, required: true }],
        description: "Fship 1kg APIs are authorized with the signature header.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "fship_surface",
    displayName: "F_BD Zonewise",
    description: "F_BD account dedicated to zonewise shipments.",
    logoUrl: logoDataUri("FS", "#0f766e", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [{ key: "signature", label: "Security Token / Signature", type: "password" as const, required: true }],
        description: "Fship Zonewise APIs are authorized with the signature header.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "fship_express",
    displayName: "F_BD Express/Air",
    description: "F_BD account dedicated to express/air shipments.",
    logoUrl: logoDataUri("FS", "#0f766e", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [{ key: "signature", label: "Security Token / Signature", type: "password" as const, required: true }],
        description: "Fship Express APIs are authorized with the signature header.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "xpressbees_1kg",
    displayName: "Xpressbees 1kg",
    description: "Xpressbees B2C account dedicated to 1kg shipments.",
    logoUrl: logoDataUri("XB", "#f6c343", "#111827"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "email", label: "Login Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "Xpressbees 1kg uses login email and password to fetch a Bearer JWT token.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "xpressbees_surface",
    displayName: "Xpressbees Zonewise",
    description: "Xpressbees B2C account dedicated to zonewise shipments.",
    logoUrl: logoDataUri("XB", "#f6c343", "#111827"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "email", label: "Login Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "Xpressbees Zonewise uses login email and password to fetch a Bearer JWT token.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "xpressbees_express",
    displayName: "Xpressbees Express/Air",
    description: "Xpressbees B2C account dedicated to express/air shipments.",
    logoUrl: logoDataUri("XB", "#f6c343", "#111827"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "email", label: "Login Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "Xpressbees Express uses login email and password to fetch a Bearer JWT token.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "nimbuspost",
    displayName: "N_XB 500g",
    description: "N_XB Partner API v2 integration for orders, shipping, tracking, NDR, warehouses, manifests, webhooks, wallet and billing operations.",
    logoUrl: logoDataUri("NP", "#111827", "#ffffff"),
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "apiKey", label: "API Key", type: "text" as const, required: true },
          { key: "apiSecret", label: "API Secret", type: "password" as const, required: true },
        ],
        description: "NimbusPost Partner API v2 uses x-api-key and x-api-secret headers.",
        values: {},
      },
      b2b: { fields: [], description: "NimbusPost credentials are configured for the Partner API integration.", values: {}, sameAsB2c: true },
    },
  },
  {
    serviceProvider: "nimbuspost_1kg",
    displayName: "N_XB 1kg",
    description: "N_XB Partner API account dedicated to 1kg shipments.",
    logoUrl: logoDataUri("NP", "#111827", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "apiKey", label: "API Key", type: "text" as const, required: true },
          { key: "apiSecret", label: "API Secret", type: "password" as const, required: true },
        ],
        description: "NimbusPost 1kg uses x-api-key and x-api-secret headers.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "nimbuspost_surface",
    displayName: "N_XB Zonewise",
    description: "N_XB Partner API account dedicated to zonewise shipments.",
    logoUrl: logoDataUri("NP", "#111827", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "apiKey", label: "API Key", type: "text" as const, required: true },
          { key: "apiSecret", label: "API Secret", type: "password" as const, required: true },
        ],
        description: "NimbusPost Zonewise uses x-api-key and x-api-secret headers.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "nimbuspost_express",
    displayName: "N_XB Express/Air",
    description: "N_XB Partner API account dedicated to express/air shipments.",
    logoUrl: logoDataUri("NP", "#111827", "#ffffff"),
    isEnabled: false,
    status: "inactive" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "apiKey", label: "API Key", type: "text" as const, required: true },
          { key: "apiSecret", label: "API Secret", type: "password" as const, required: true },
        ],
        description: "NimbusPost Express uses x-api-key and x-api-secret headers.",
        values: {},
      },
      b2b: { fields: [], description: "B2B credentials are not configured for this B2C courier card.", values: {}, sameAsB2c: false },
    },
  },
  {
    serviceProvider: "xpressbees",
    displayName: "Xpressbees 500g",
    description: "Xpressbees B2C forward and reverse shipment integration.",
    logoUrl: logoDataUri("XB", "#f6c343", "#111827"),
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          {
            key: "email",
            label: "Login Email",
            type: "text" as const,
            required: true,
          },
          {
            key: "password",
            label: "Password",
            type: "password" as const,
            required: true,
          },
        ],
        description: "Xpressbees B2C uses login email and password to fetch a Bearer JWT token.",
        values: {},
      },
      b2b: {
        fields: [],
        description: "B2B credentials are not configured for this B2C courier card.",
        values: {},
        sameAsB2c: false,
      },
    },
  },
];

async function seed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info("Connected to MongoDB for seeding service providers");

  const providerKeys = serviceProviders.map((sp) => sp.serviceProvider);
  const deleted = await ServiceProvider.deleteMany({
    serviceProvider: { $nin: providerKeys },
  });
  if (deleted.deletedCount > 0) {
    logger.info(`Removed ${deleted.deletedCount} old service provider(s)`);
  }

  for (const sp of serviceProviders) {
    const existing = await ServiceProvider.findOne({ serviceProvider: sp.serviceProvider }).lean();
    const existingB2cValues = existing?.credentials?.b2c?.values ?? {};
    const existingB2bValues = existing?.credentials?.b2b?.values ?? {};
    const existingSameAsB2c = existing?.credentials?.b2b?.sameAsB2c ?? false;
    // Preserve admin-toggled status/isEnabled when the record already exists
    const isEnabled = existing ? existing.isEnabled : sp.isEnabled;
    const status = existing ? existing.status : sp.status;

    await ServiceProvider.findOneAndUpdate(
      { serviceProvider: sp.serviceProvider },
      {
        $set: {
          displayName: sp.displayName,
          description: sp.description,
          logoUrl: sp.logoUrl,
          isEnabled,
          status,
          credentials: {
            b2c: {
              ...sp.credentials.b2c,
              values: existingB2cValues,
            },
            b2b: {
              ...sp.credentials.b2b,
              values: existingB2bValues,
              sameAsB2c: existingSameAsB2c,
            },
          },
        },
        $setOnInsert: { serviceProvider: sp.serviceProvider },
      },
      { upsert: true, returnDocument: "after" },
    );
    logger.info(`Seeded provider: ${sp.displayName} (${sp.serviceProvider})`);
  }

  logger.info("Service providers seeding complete");
  await mongoose.disconnect();
}

seed().catch((err) => {
  logger.error("Service provider seeding failed", err);
  process.exit(1);
});
