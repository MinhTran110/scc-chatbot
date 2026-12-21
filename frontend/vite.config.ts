import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.FRONTEND_PORT ?? 5173),
    strictPort: true,
    proxy: {
      "/api": { target: process.env.BACKEND_URL ?? "http://127.0.0.1:8010", changeOrigin: true },
      "/health": { target: process.env.BACKEND_URL ?? "http://127.0.0.1:8010", changeOrigin: true },
    },
  },
});
