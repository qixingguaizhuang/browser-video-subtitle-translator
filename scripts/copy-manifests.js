import { copyFile, cp, mkdir } from "node:fs/promises";

await copyFile("manifest.json", "dist/chromium/manifest.json");
await copyFile(
  "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs",
  "dist/chromium/assets/ort-wasm-simd-threaded.asyncify.mjs"
);
await copyFile(
  "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm",
  "dist/chromium/assets/ort-wasm-simd-threaded.asyncify.wasm"
);
await mkdir("dist/firefox", { recursive: true });
await cp("dist/chromium", "dist/firefox", { recursive: true });
await copyFile("manifest.firefox.json", "dist/firefox/manifest.json");
