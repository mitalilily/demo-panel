# Demo Panel

Seller operations, administration, and an Express API, branded for SearchCraft Digital. There is no marketing landing page. The seller root opens the authenticated workspace.

| Application | VPS address |
| --- | --- |
| Seller | https://app.searchcraftdigital.tech |
| Administration | https://admin.searchcraftdigital.tech |
| API health | https://api.searchcraftdigital.tech/api/health |

The application uses Node 24, React, Vite, TypeScript, and MongoDB. Project collections use the demo_panel_ prefix, and generated business references use DP-.

## Local development

Install Node 24.14 or a compatible newer Node 24 release. Provide a dedicated MongoDB database named demo_panel.

    npm ci
    Copy-Item server/.env.example server/.env
    Copy-Item client/.env.example client/.env
    Copy-Item admin/.env.example admin/.env

Fill the database URI, a random JWT secret, and fresh bootstrap administrator and seller passwords in server/.env. Never commit this file.

    npm run migrate:up --workspace=server
    npm run indexes:sync --workspace=server
    npm run seed:all --workspace=server
    npm run migrate:demopanel-ids --workspace=server
    npm run dev:all

Seller development uses port 5173, admin uses 5174, and API uses 5113. VITE_API_URL=/api keeps browser requests on the same origin. Set DEMO_PANEL_API_TARGET when the development API runs elsewhere.

## Builds and checks

    npm run build
    npm run migrate:status --workspace=server
    npm run indexes:check --workspace=server
    npm run test:storage --workspace=server

The seed:all command runs local seeds in dependency order. It requires the demo_panel database and writes server/.deploy/seed-report.json. The core seed creates roles, plans, one administrator, one seller, and a zero-balance wallet. Other seeds provide courier configuration, B2C zones, B2B zone/pincode/rate templates, and public postal locations.

Live Delhivery pickup, Ekart pickup, and Xpressbees courier imports need fresh integration credentials; they are reported as deferred when unavailable. Account-specific Xpressbees franchise courier IDs use XPRESSBEES_B2C_COURIER_ID and XPRESSBEES_B2B_COURIER_ID. Unconfigured service providers remain inactive. Seeded rates are configuration templates to review before enabling live shipping.

## VPS operation

Everything for this project lives under /opt/demo-panel:

| Path/resource | Purpose |
| --- | --- |
| app | Source, dependencies, and builds |
| runtime/node | Private Node 24 runtime |
| data/mongodb | Dedicated database volume |
| data/uploads | Persistent authenticated document storage |
| .secrets | Private credentials and database initialization |
| .pm2 | This project's separate PM2 process list |
| demo-panel-mongo | MongoDB container, loopback port 27390 |
| demo-panel-pm2.service | Startup service for three application processes |

Demo Panel has its own Nginx virtual-host file. Existing project configurations remain unchanged. The SearchCraft subdomains resolve directly to this VPS. Existing temporary aliases redirect to the matching SearchCraft domain. DNS, certificates and demo access are documented in [deploy/SEARCHCRAFT-DOMAIN.md](deploy/SEARCHCRAFT-DOMAIN.md).

    sudo -u demo-panel env PM2_HOME=/opt/demo-panel/.pm2 \
      PATH=/opt/demo-panel/runtime/node/bin:/usr/bin:/bin pm2 ls

    systemctl status demo-panel-pm2
    docker ps --filter name=demo-panel-mongo

The PM2 applications are demo-panel-seller, demo-panel-admin, and demo-panel-api. Use the dedicated PM2 home shown above and target a specific process when restarting it.

The web servers serve production bundles and proxy /api and /socket.io to the API. MongoDB is authenticated and reachable only on loopback. API metrics require a private bearer token. Document files use existing authenticated API routes.

The public deployment uses HTTPS with COOKIE_SECURE=true and same-site cookies. Node applications listen only on loopback; Nginx handles public TLS. The project certificate is renewed by Certbot.

For subsequent releases, back up this project's database and uploads, build the release, apply forward migrations and indexes, then reload only this project's PM2 processes. Review seed cleanup behavior before rerunning configuration seeds against operational data.

## Integration configuration

The initial deployment supports password login and local persistent document storage. Live courier booking/tracking, payments, email/OTP/password recovery, Google OAuth, and WhatsApp require fresh credentials and account configuration.

Enable seller OTP UI with VITE_OTP_ENABLED=true only after email delivery is configured, then rebuild. Without email configuration, OTP and password recovery return an explicit unavailable message. Automated courier jobs remain disabled with RUN_CRONS=false until integrations are ready.

The brand logo comes from the user-selected SearchCraft Digital website. The UI uses its teal and orange with neutral white and gray surfaces.

PDF labels use the official Puppeteer-pinned Chrome in the project cache. The private XDG cache/config paths allow rendering under the dedicated service user. Run deploy/pdf-smoke-test.mjs from the server directory after installation to verify label output.
