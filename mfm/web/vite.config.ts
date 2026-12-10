import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The dashboard and its API share one origin: in dev Vite proxies /api to the MFM backend
// (mfm/backend, AURIC_PORT 3500), in production one Worker serves both. Same origin is what lets
// the session cookie be host-only and SameSite=Strict.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 5181,
    strictPort: true,
    proxy: { "/api": { target: process.env.MFM_API_PROXY_TARGET ?? "http://localhost:3500", changeOrigin: false } },
  },
});
