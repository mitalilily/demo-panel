import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiUrl = env.DEMO_PANEL_API_TARGET ?? "http://localhost:5113";
  const devPort = parseInt(env.VITE_DEV_PORT ?? "5174", 10);

  return {
    plugins: [react()],
    resolve: {
      alias: { "@": path.resolve(__dirname, "./src") },
    },
    server: {
      port: devPort,
      strictPort: false,
      proxy: {
        "/api": {
          target: apiUrl,
          changeOrigin: true,
          secure: apiUrl.startsWith("https://"),
          configure: (proxy) => {
            // Local previews forward to the explicitly configured API, without a browser Origin.
            if (apiUrl.startsWith("https://")) proxy.on("proxyReq", request => request.removeHeader("origin"));
          },
        },
      },
    },
  };
});
