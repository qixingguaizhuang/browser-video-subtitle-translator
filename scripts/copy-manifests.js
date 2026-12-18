import { copyFile, cp, mkdir } from "node:fs/promises";

await copyFile("manifest.json", "dist/chromium/manifest.json");
await mkdir("dist/firefox", { recursive: true });
await cp("dist/chromium", "dist/firefox", { recursive: true });
await copyFile("manifest.firefox.json", "dist/firefox/manifest.json");
