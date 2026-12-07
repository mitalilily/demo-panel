const path = require("node:path");
const base = __dirname;
const interpreter = process.env.DEMO_PANEL_NODE || process.execPath;
module.exports = {
  apps: [
    {
      name: "demo-panel-api", cwd: path.join(base, "server"), script: "dist/index.js", interpreter,
      env: { NODE_ENV: "production" }, max_memory_restart: "650M", time: true,
    },
    ...[["seller", "client", 5111], ["admin", "admin", 5112]].map(([name, panel, port]) => ({
      name: "demo-panel-" + name, cwd: base, script: "deploy/web-server.mjs", interpreter,
      env: { NODE_ENV: "production", PANEL: panel, PORT: port, API_PORT: 5113, HOST: "127.0.0.1" },
      max_memory_restart: "160M", time: true,
    })),
  ],
};
