"""Provision fresh Demo Panel credentials on its VPS, never in source control."""
import pathlib, secrets, os, pwd, json
base = pathlib.Path("/opt/demo-panel")
assert base.resolve() == pathlib.Path("/opt/demo-panel")
secure = base / ".secrets"
secure.mkdir(mode=0o700, exist_ok=True)
credentials = secure / "credentials.json"
if credentials.exists():
    values = json.loads(credentials.read_text())
else:
    values = {
        "database_root": secrets.token_urlsafe(40),
        "database_app": secrets.token_urlsafe(40),
        "jwt": secrets.token_hex(64),
        "metrics": secrets.token_urlsafe(40),
        "admin_email": "admin@demo-panel.local",
        "admin_password": secrets.token_urlsafe(22),
        "seller_email": "seller@demo-panel.local",
        "seller_password": secrets.token_urlsafe(22),
    }
    credentials.write_text(json.dumps(values, indent=2))
    credentials.chmod(0o600)
access = secure / "panel-access.txt"
access.write_text(
    "Demo Panel access\n\nSeller: https://demo-panel-seller.72.60.96.97.sslip.io\nEmail: " + values["seller_email"] +
    "\nPassword: " + values["seller_password"] +
    "\n\nAdmin: https://demo-panel-admin.72.60.96.97.sslip.io\nEmail: " + values["admin_email"] +
    "\nPassword: " + values["admin_password"] + "\n"
)
access.chmod(0o600)
mongo_env = secure / "mongo.env"
mongo_env.write_text("MONGO_INITDB_ROOT_USERNAME=demo_panel_root\nMONGO_INITDB_ROOT_PASSWORD=" + values["database_root"] + "\nDEMO_PANEL_DB_PASSWORD=" + values["database_app"] + "\n")
mongo_env.chmod(0o600)
init = secure / "mongo-init.js"
init.write_text('db.getSiblingDB("demo_panel").createUser({user: "demo_panel_app", pwd: process.env.DEMO_PANEL_DB_PASSWORD, roles: [{role: "readWrite", db: "demo_panel"}]});\n')
init.chmod(0o644)
env = {
    "NODE_ENV": "production", "HOST": "127.0.0.1", "PORT": "5113",
    "CLIENT_URL": "https://demo-panel-seller.72.60.96.97.sslip.io", "ADMIN_URL": "https://demo-panel-admin.72.60.96.97.sslip.io",
    "API_PUBLIC_URL": "https://demo-panel-api.72.60.96.97.sslip.io/api",
    "MONGODB_URI": "mongodb://demo_panel_app:" + values["database_app"] + "@127.0.0.1:27390/demo_panel?authSource=demo_panel&retryWrites=false",
    "JWT_SECRET": values["jwt"], "METRICS_TOKEN": values["metrics"], "COOKIE_SECURE": "true",
    "BOOTSTRAP_ADMIN_EMAIL": values["admin_email"], "BOOTSTRAP_ADMIN_PASSWORD": values["admin_password"],
    "DEMO_SELLER_EMAIL": values["seller_email"], "DEMO_SELLER_PASSWORD": values["seller_password"],
    "RUN_CRONS": "false", "LOG_LEVEL": "info", "EMAIL_FROM_NAME": "Demo Panel",
    "EMAIL_FROM": "support@demo-panel.local", "SUPPORT_EMAIL": "support@demo-panel.local",
    "TRACKING_BASE_URL": "https://demo-panel-seller.72.60.96.97.sslip.io/track",
    "PUPPETEER_CACHE_DIR": "/opt/demo-panel/.cache/puppeteer",
    "XDG_CONFIG_HOME": "/opt/demo-panel/.cache/chrome-config",
    "XDG_CACHE_HOME": "/opt/demo-panel/.cache",
    "S3_BUCKET": "demo-panel-documents",
    "STORAGE_DRIVER": "local", "LOCAL_STORAGE_DIR": "/opt/demo-panel/data/uploads",
}
uploads = base / "data/uploads"
uploads.mkdir(mode=0o700, exist_ok=True)
account = pwd.getpwnam("demo-panel")
os.chown(uploads, account.pw_uid, account.pw_gid)
server_env = base / "app/server/.env"
server_env.write_text("".join(key + "=" + value + "\n" for key, value in env.items()))
server_env.chmod(0o600)
account = pwd.getpwnam("demo-panel")
os.chown(server_env, account.pw_uid, account.pw_gid)
print("Fresh Demo Panel environment written; credentials are private.")
