"""Attach SearchCraft subdomains to the existing isolated Demo Panel deployment."""
import datetime
import hashlib
import json
import os
import pathlib
import shutil
import subprocess

base = pathlib.Path("/opt/demo-panel")
app = base / "app"
assert app.resolve() == pathlib.Path("/opt/demo-panel/app")
stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H%M%S")
backup = base / "backups" / ("searchcraft-domain-" + stamp)
backup.mkdir(mode=0o700)
nginx = pathlib.Path("/etc/nginx/sites-available/demo-panel.conf")
others = {str(p): hashlib.sha256(p.read_bytes()).hexdigest()
          for p in pathlib.Path("/etc/nginx/sites-enabled").iterdir()
          if p.resolve() != nginx.resolve()}
shutil.copy2(nginx, backup / "nginx.conf")
shutil.copy2(app / "server/.env", backup / "server.env")
subprocess.run(["tar", "-czf", str(backup / "application.tar.gz"),
                "--exclude=node_modules", "--exclude=.git", "-C", str(base), "app"], check=True)
for p in backup.iterdir():
    p.chmod(0o600)

hosts = ["app.searchcraftdigital.tech", "admin.searchcraftdigital.tech", "api.searchcraftdigital.tech"]
old_config = nginx.read_text()
challenge = "\nserver { listen 80; listen [::]:80; server_name " + " ".join(hosts) + ";\n"
challenge += " location ^~ /.well-known/acme-challenge/ { root /opt/demo-panel/acme; }\n location / { return 503; }\n}\n"
if not (pathlib.Path("/etc/letsencrypt/live/searchcraft-demo/fullchain.pem")).exists():
    nginx.write_text(old_config + challenge)
    subprocess.run(["nginx", "-t"], check=True)
    subprocess.run(["systemctl", "reload", "nginx"], check=True)
    command = ["certbot", "certonly", "--webroot", "-w", str(base / "acme"),
               "--cert-name", "searchcraft-demo", "--non-interactive", "--register-unsafely-without-email", "--agree-tos"]
    for host in hosts:
        command += ["-d", host]
    try:
        subprocess.run(command, check=True)
    except Exception:
        shutil.copy2(backup / "nginx.conf", nginx)
        subprocess.run(["nginx", "-t"], check=True)
        subprocess.run(["systemctl", "reload", "nginx"], check=True)
        raise

nginx.write_text((app / "deploy/nginx-demo-panel.conf").read_text())
subprocess.run(["nginx", "-t"], check=True)
subprocess.run(["systemctl", "reload", "nginx"], check=True)
hook = pathlib.Path("/etc/letsencrypt/renewal-hooks/deploy/demo-panel.sh")
shutil.copy2(app / "deploy/renew-demo-panel.sh", hook)
hook.chmod(0o755)
updates = {"CLIENT_URL": "https://" + hosts[0], "ADMIN_URL": "https://" + hosts[1],
           "API_PUBLIC_URL": "https://" + hosts[2] + "/api",
           "TRACKING_BASE_URL": "https://" + hosts[0] + "/track"}
env_file = app / "server/.env"
lines = env_file.read_text().splitlines()
lines = [line for line in lines if line.split("=", 1)[0] not in updates]
env_file.write_text("\n".join(lines + [key + "=" + value for key, value in updates.items()]) + "\n")
env_file.chmod(0o600)
env = dict(os.environ)
env["PATH"] = str(base / "runtime/node/bin") + ":" + env["PATH"]
for line in env_file.read_text().splitlines():
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        env[key] = value
subprocess.run(["runuser", "-u", "demo-panel", "--", "env", "PATH=" + env["PATH"],
                "PM2_HOME=/opt/demo-panel/.pm2", "pm2", "restart", "demo-panel-api", "--update-env"], check=True)
subprocess.run(["runuser", "-u", "demo-panel", "--", "env", "PATH=" + env["PATH"],
                "PM2_HOME=/opt/demo-panel/.pm2", "pm2", "save"], check=True)
subprocess.run([str(base / "runtime/node/bin/node"), str(app / "deploy/smoke-test.mjs")], cwd=app / "server", env=env, check=True)
subprocess.run([str(base / "runtime/node/bin/node"), str(app / "deploy/admin-live-check.mjs")], cwd=app / "server", env=env, check=True)
for file, digest in others.items():
    assert hashlib.sha256(pathlib.Path(file).read_bytes()).hexdigest() == digest, file
values = json.loads((base / ".secrets/credentials.json").read_text())
access = "SearchCraft demo access\n\n"
for panel, prefix in [("Seller", "seller"), ("Admin", "admin")]:
    access += panel + ": https://" + hosts[0 if prefix == "seller" else 1] + "\nEmail: " + values[prefix + "_email"] + "\nPassword: " + values[prefix + "_password"] + "\n\n"
access += "API: https://" + hosts[2] + "/api/health\n"
(base / ".secrets/panel-access.txt").write_text(access)
(base / ".secrets/panel-access.txt").chmod(0o600)
print("SEARCHCRAFT_DOMAINS_VERIFIED; other Nginx sites unchanged; backup:", backup)
