"""Prepare an isolated Demo Panel release and backup, without modifying other apps."""
import pathlib, subprocess, os, json, tarfile, datetime

base = pathlib.Path("/opt/demo-panel")
assert base.resolve() == pathlib.Path("/opt/demo-panel")
stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H%M%S")
backup = base / "backups" / ("admin-operations-" + stamp)
backup.mkdir(parents=True, mode=0o700)
os.chmod(backup.parent, 0o700)
subprocess.run(["tar", "-czf", str(backup / "application.tar.gz"), "--exclude=node_modules", "--exclude=.git", "-C", str(base), "app"], check=True)
subprocess.run(["sh", "-c", "sha256sum /etc/nginx/sites-enabled/*"], stdout=(backup / "nginx-before.sha256").open("w"), check=True)
values = json.loads((base / ".secrets/credentials.json").read_text())
config = json.dumps({"uri": "mongodb://demo_panel_root:" + values["database_root"] + "@127.0.0.1:27017/demo_panel?authSource=admin"})
subprocess.run(["docker", "exec", "-i", "demo-panel-mongo", "sh", "-c", "umask 077; cat > /tmp/demo-panel-feature-backup.yml"], input=config.encode(), check=True)
try:
    subprocess.run(["docker", "exec", "demo-panel-mongo", "mongodump", "--config", "/tmp/demo-panel-feature-backup.yml", "--db", "demo_panel", "--archive=/tmp/demo-panel-feature-backup.gz", "--gzip"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.run(["docker", "cp", "demo-panel-mongo:/tmp/demo-panel-feature-backup.gz", str(backup / "database.archive.gz")], check=True, stdout=subprocess.DEVNULL)
finally:
    subprocess.run(["docker", "exec", "demo-panel-mongo", "rm", "-f", "/tmp/demo-panel-feature-backup.yml", "/tmp/demo-panel-feature-backup.gz"], check=True)
for file in backup.iterdir(): file.chmod(0o600)
stage = base / "releases" / ("admin-operations-" + stamp)
stage.mkdir(parents=True)
with tarfile.open(base / "admin-feature-source.tar.gz") as archive:
    for member in archive.getmembers():
        assert (stage / member.name).resolve().is_relative_to(stage.resolve()), "Unsafe archive path"
    archive.extractall(stage, filter="data")
environment = dict(os.environ)
environment["PATH"] = str(base / "runtime/node/bin") + ":" + environment["PATH"]
environment["PUPPETEER_SKIP_DOWNLOAD"] = "true"
with (stage / "dependency-install.log").open("w") as log:
    subprocess.run(["nice", "-n", "10", "npm", "ci", "--include=dev", "--no-audit", "--no-fund"], cwd=stage, env=environment, stdout=log, stderr=subprocess.STDOUT, check=True)
(base / ".secrets/admin-release.json").write_text(json.dumps({"stage": str(stage), "backup": str(backup)}))
(base / ".secrets/admin-release.json").chmod(0o600)
print("Demo Panel backup:", backup)
print("Isolated staging directory:", stage)
