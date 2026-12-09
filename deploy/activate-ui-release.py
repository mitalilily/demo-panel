"""Activate verified UI assets without restarting the API or changing other projects."""
import hashlib
import json
import os
import pathlib
import subprocess

base = pathlib.Path("/opt/demo-panel")
release = json.loads((base / ".secrets/ui-release.json").read_text())
stage = pathlib.Path(release["stage"]).resolve()
backup = pathlib.Path(release["backup"]).resolve()
app = base / "app"
assert stage.is_relative_to(base / "releases") and backup.is_relative_to(base / "backups")
assert app.resolve() == pathlib.Path("/opt/demo-panel/app")
assert (stage / ".ui-builds-passed").is_file(), "Build both panels first"
for panel in ("client", "admin"):
    assert "SearchCraft" in (stage / panel / "dist/index.html").read_text()
    assert list((stage / panel / "dist/assets").glob("WorldCanvas-*.js"))

# Only this application's config may differ after the reload.
previous = {}
for line in (backup / "nginx-before.sha256").read_text().splitlines():
    digest, name = line.split(maxsplit=1)
    previous[name] = digest
nginx = pathlib.Path("/etc/nginx/sites-available/demo-panel.conf")
new_nginx = (stage / "deploy/nginx-demo-panel.conf").read_bytes()
for name, digest in previous.items():
    current = hashlib.sha256(pathlib.Path(name).read_bytes()).hexdigest()
    if pathlib.Path(name).resolve() == nginx:
        assert current in (digest, hashlib.sha256(new_nginx).hexdigest()), name
    else:
        assert current == digest, name
assert nginx.resolve() == nginx
old_nginx = nginx.read_bytes()
try:
    nginx.write_bytes(new_nginx)
    subprocess.run(["nginx", "-t"], check=True)
except Exception:
    nginx.write_bytes(old_nginx)
    raise

# Copy source and immutable assets first. Keep old hashed chunks for open sessions.
subprocess.run(["rsync", "-a", "--exclude=node_modules", "--exclude=dist", "--exclude=.env", "--exclude=.git", "--exclude=test-storage", "--exclude=*.tsbuildinfo", "--exclude=*.log", "--exclude=.ui-builds-passed", str(stage) + "/", str(app) + "/"], check=True)
for panel in ("client", "admin"):
    source = stage / panel / "dist"
    destination = app / panel / "dist"
    subprocess.run(["rsync", "-a", "--exclude=index.html", str(source) + "/", str(destination) + "/"], check=True)
    temporary = destination / "index.html.next"
    temporary.write_bytes((source / "index.html").read_bytes())
    os.replace(temporary, destination / "index.html")
subprocess.run(["chown", "-R", "demo-panel:demo-panel", str(app)], check=True)
(app / "server/.env").chmod(0o600)
subprocess.run(["systemctl", "reload", "nginx"], check=True)
for name, digest in previous.items():
    if pathlib.Path(name).resolve() != nginx:
        assert hashlib.sha256(pathlib.Path(name).read_bytes()).hexdigest() == digest, name
print("SEARCHCRAFT_UI_RELEASE_ACTIVATED", stage, flush=True)
