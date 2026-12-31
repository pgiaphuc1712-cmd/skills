import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    allowedHosts: ["5173-iy9wi0qrsa1cs2fg7pic7.e2b.app"],
  },
  preview: {
    host: "0.0.0.0",
    port: 4173,
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ["three"],
        },
      },
    },
  },
  worker: {
    format: "es",
  },
  test: {
    exclude: ["tests/e2e/**", "node_modules/**"],
    environment: "jsdom",
  },
});
