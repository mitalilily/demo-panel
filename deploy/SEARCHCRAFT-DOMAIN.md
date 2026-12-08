# SearchCraft deployment

The seller panel is served at https://app.searchcraftdigital.tech, the administrator at https://admin.searchcraftdigital.tech, and the API at https://api.searchcraftdigital.tech/api/health.

All three DNS A records point to `72.60.96.97` with a 300-second TTL. The root domain and www records are independent and must remain unchanged.

Nginx proxies only this application's loopback ports 5111 (seller), 5112 (admin), and 5113 (API). The existing VPS aliases remain available. The SearchCraft certificate uses Certbot's `searchcraft-demo` lineage; the dedicated renewal hook reloads Nginx after successful renewal. Run `python3 deploy/configure-searchcraft-domain.py` from the VPS app directory after deploying the configuration files. It backs up this app and checks that the other enabled Nginx sites remain unchanged.

Credentials remain outside source control in `/opt/demo-panel/.secrets/panel-access.txt`. `npm run seed:sample --workspace server` populates connected sample shipments, wallet transactions, invoices, COD remittances, tracking, support tickets, warehouse and operations records. The configured demo seller also has a completed sample profile. Sample shipments are guarded against live carrier booking. Courier, payment and notification integrations require fresh credentials before live use.

The transparent SearchCraft PNG is used in both panels, loading states, favicons, email, labels, manifests and invoices. Workspace master: `admin/src/assets/demo-panel-logo.png`. Created using the built-in imagegen tool with background extraction: “Remove only the surrounding gray photographic background and its shadow; preserve the teal, orange, navy and white artwork and supplied lettering; output genuine alpha transparency.”
