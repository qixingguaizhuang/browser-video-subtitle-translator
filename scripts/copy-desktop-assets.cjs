"use strict";

const { copyFile, mkdir } = require("node:fs/promises");

async function copyRuntimeAssets() {
  await mkdir("dist/desktop/assets", { recursive: true });
  await copyFile(
    "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs",
    "dist/desktop/assets/ort-wasm-simd-threaded.asyncify.mjs"
  );
}

copyRuntimeAssets().catch((error) => {
  console.error(`复制桌面版运行时资源失败：${error.message}`);
  process.exitCode = 1;
});
