import { resolve } from "node:path";
import { defineConfig } from "vite";

const root = import.meta.dirname;

export default defineConfig({
  root: resolve(root, "desktop"),
  base: "./",
  publicDir: resolve(root, "desktop/public"),
  build: {
    outDir: resolve(root, "dist/desktop"),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(root, "desktop/index.html"),
      output: {
        assetFileNames: (assetInfo) => assetInfo.name === "ort-wasm-simd-threaded.asyncify.wasm"
          ? "assets/ort-wasm-simd-threaded.asyncify.wasm"
          : "assets/[name]-[hash][extname]"
      }
    }
  }
});
