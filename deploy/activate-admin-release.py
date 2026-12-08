"""Activate an already tested release inside the existing, isolated Demo Panel app."""
import pathlib, json, os, subprocess

base = pathlib.Path("/opt/demo-panel")
assert base.resolve() == pathlib.Path("/opt/demo-panel")
release = json.loads((base / ".secrets/admin-release.json").read_text())
stage = pathlib.Path(release["stage"])
assert stage.resolve().is_relative_to(base / "releases")
app = base / "app"
assert app.resolve() == pathlib.Path("/opt/demo-panel/app")
assert (stage / ".checks-passed").is_file(), "Finish the staged builds and tests before activation"
for workspace in ["admin", "client"]:
    assert "SearchCraft" in (stage / workspace / "dist/index.html").read_text()
env = dict(os.environ)
env["PATH"] = str(base / "runtime/node/bin") + ":" + env["PATH"]
for line in (app / "server/.env").read_text().splitlines():
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        env[key] = value
env["NODE_NO_WARNINGS"] = "1"
subprocess.run(["npm", "run", "migrate:up"], cwd=stage / "server", env=env, check=True)
subprocess.run(["npm", "run", "indexes:check"], cwd=stage / "server", env=env, check=True)
subprocess.run(["npm", "run", "seed:sample"], cwd=stage / "server", env=env, check=True)
subprocess.run(["npm", "run", "seed:sample"], cwd=stage / "server", env=env, check=True)
subprocess.run(["rsync", "-a", "--exclude=node_modules", "--exclude=.env", "--exclude=.git", "--exclude=test-storage", "--exclude=*.tsbuildinfo", "--exclude=.checks-passed", "--exclude=*.log", str(stage) + "/", str(app) + "/"], check=True)
environment_file = app / "server/.env"
text = environment_file.read_text()
text = "\n".join("EMAIL_FROM_NAME=SearchCraft" if line.startswith("EMAIL_FROM_NAME=") else line for line in text.splitlines()) + "\n"
environment_file.write_text(text)
subprocess.run(["chown", "-R", "demo-panel:demo-panel", str(app)], check=True)
environment_file.chmod(0o600)
subprocess.run(["runuser", "-u", "demo-panel", "--", "env", "PATH=" + env["PATH"], "PM2_HOME=/opt/demo-panel/.pm2", "pm2", "restart", "demo-panel-api", "demo-panel-admin", "demo-panel-seller", "--update-env"], check=True)
subprocess.run(["runuser", "-u", "demo-panel", "--", "env", "PATH=" + env["PATH"], "PM2_HOME=/opt/demo-panel/.pm2", "pm2", "save"], check=True)
subprocess.run([str(base / "runtime/node/bin/node"), str(app / "deploy/smoke-test.mjs")], cwd=app / "server", env=env, check=True)
subprocess.run(["sha256sum", "-c", str(pathlib.Path(release["backup"]) / "nginx-before.sha256")], check=True)
print("SEARCHCRAFT_RELEASE_ACTIVATED")
