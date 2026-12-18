import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/chromium",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(import.meta.dirname, "popup.html"),
        engine: resolve(import.meta.dirname, "engine.html"),
        content: resolve(import.meta.dirname, "content.js")
      },
      output: {
        entryFileNames: (chunk) => chunk.name === "content" ? "content.js" : "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]"
      }
    }
  }
});
