import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync, readdirSync } from "node:fs";
import path from "path";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [
    react(),
    {
      name: "bundle-pdfjs-decoders",
      apply: "build",
      generateBundle() {
        const dir = path.resolve(__dirname, "node_modules/pdfjs-dist/wasm");
        // PDF.js requests these files by name at runtime, including its JS fallbacks.
        for (const name of readdirSync(dir)) {
          this.emitFile({
            type: "asset",
            fileName: `pdfjs-wasm/${name}`,
            source: readFileSync(path.join(dir, name)),
          });
        }
      },
    },
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  worker: { format: "es" },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
