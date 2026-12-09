"""Stage frontend changes privately, with backups, without changing the running app."""
import datetime
import json
import os
import pathlib
import subprocess
import tarfile

base = pathlib.Path("/opt/demo-panel")
app = base / "app"
assert app.resolve() == pathlib.Path("/opt/demo-panel/app")
stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H%M%S")
stage = base / "releases" / ("interface-" + stamp)
backup = base / "backups" / ("interface-" + stamp)
stage.mkdir(parents=True)
backup.mkdir(mode=0o700)
subprocess.run(["tar", "-czf", str(backup / "application.tar.gz"), "--exclude=node_modules", "--exclude=.git", "-C", str(base), "app"], check=True)
with (backup / "nginx-before.sha256").open("w") as output:
    subprocess.run(["sh", "-c", "sha256sum /etc/nginx/sites-enabled/*"], stdout=output, check=True)
values = json.loads((base / ".secrets/credentials.json").read_text())
config = json.dumps({"uri": "mongodb://demo_panel_root:" + values["database_root"] + "@127.0.0.1:27017/demo_panel?authSource=admin"})
subprocess.run(["docker", "exec", "-i", "demo-panel-mongo", "sh", "-c", "umask 077; cat > /tmp/demo-panel-ui-backup.yml"], input=config.encode(), check=True)
try:
    subprocess.run(["docker", "exec", "demo-panel-mongo", "mongodump", "--config", "/tmp/demo-panel-ui-backup.yml", "--db", "demo_panel", "--archive=/tmp/demo-panel-ui-backup.gz", "--gzip"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.run(["docker", "cp", "demo-panel-mongo:/tmp/demo-panel-ui-backup.gz", str(backup / "database.archive.gz")], check=True, stdout=subprocess.DEVNULL)
finally:
    subprocess.run(["docker", "exec", "demo-panel-mongo", "rm", "-f", "/tmp/demo-panel-ui-backup.yml", "/tmp/demo-panel-ui-backup.gz"], check=True)
for file in backup.iterdir():
    file.chmod(0o600)
subprocess.run(["rsync", "-a", "--exclude=node_modules", "--exclude=dist", "--exclude=.env", "--exclude=.git", "--exclude=*.tsbuildinfo", "--exclude=*.log", str(app) + "/", str(stage) + "/"], check=True)
with tarfile.open(base / "interface-source.tar.gz") as archive:
    for member in archive.getmembers():
        assert (stage / member.name).resolve().is_relative_to(stage.resolve())
    archive.extractall(stage, filter="data")
environment = dict(os.environ)
environment["PATH"] = str(base / "runtime/node/bin") + ":" + environment["PATH"]
environment["PUPPETEER_SKIP_DOWNLOAD"] = "true"
environment["NODE_OPTIONS"] = "--max-old-space-size=1536"
with (stage / "dependency-install.log").open("w") as log:
    subprocess.run(["nice", "-n", "10", "npm", "ci", "--include=dev", "--ignore-scripts", "--no-audit", "--no-fund"], cwd=stage, env=environment, stdout=log, stderr=subprocess.STDOUT, check=True)
state = base / ".secrets/ui-release.json"
state.write_text(json.dumps({"stage": str(stage), "backup": str(backup)}))
state.chmod(0o600)
print("UI_RELEASE_PREPARED", stage, "backup:", backup, flush=True)
