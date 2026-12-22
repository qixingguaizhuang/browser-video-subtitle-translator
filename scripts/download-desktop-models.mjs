import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline as streamPipeline } from "node:stream/promises";
import { ModelRegistry, env } from "@huggingface/transformers";

const MODEL_REVISION = "main";
const MODEL_SPECS = [
  { task: "automatic-speech-recognition", id: "Xenova/whisper-tiny", dtype: "q8" },
  { task: "translation", id: "Xenova/nllb-200-distilled-600M", dtype: "q8" }
];
const MODEL_ROOT = path.resolve("desktop/public/models");
const MANIFEST_PATH = path.join(MODEL_ROOT, ".bundle-manifest.json");

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = false;

function isWithinRoot(filePath) {
  const relative = path.relative(MODEL_ROOT, filePath);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function getModelFilePath(modelId, file) {
  if (path.isAbsolute(file) || file.split(/[\\/]/).includes("..")) {
    throw new Error(`模型仓库返回了无效文件路径：${file}`);
  }
  const filePath = path.resolve(MODEL_ROOT, modelId, file);
  if (!isWithinRoot(filePath)) {
    throw new Error(`模型文件路径超出模型目录：${file}`);
  }
  return filePath;
}

async function readManifest() {
  try {
    return JSON.parse(await readFile(MANIFEST_PATH, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error(`读取模型清单失败：${error.message}`);
  }
}

function hasExpectedModels(manifest) {
  return manifest?.schemaVersion === 1
    && MODEL_SPECS.every((model) => manifest.models?.some((saved) =>
      saved.id === model.id
      && saved.task === model.task
      && saved.dtype === model.dtype
      && saved.revision === MODEL_REVISION
      && saved.files?.length > 0
    ));
}

async function isFileReady(modelId, file) {
  try {
    const filePath = getModelFilePath(modelId, file.path);
    const info = await stat(filePath);
    return info.isFile() && info.size > 0 && info.size === file.size;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function getMissingFiles(manifest) {
  if (!hasExpectedModels(manifest)) return null;
  const missing = [];
  for (const model of manifest.models) {
    for (const file of model.files) {
      if (!await isFileReady(model.id, file)) {
        missing.push({ modelId: model.id, file: file.path, size: file.size });
      }
    }
  }
  return missing;
}

async function downloadFile(modelId, file) {
  const targetPath = getModelFilePath(modelId, file);
  await mkdir(path.dirname(targetPath), { recursive: true });

  const encodedPath = file.split("/").map(encodeURIComponent).join("/");
  const url = `https://huggingface.co/${modelId}/resolve/${MODEL_REVISION}/${encodedPath}`;
  console.log(`正在下载 ${modelId}/${file}`);
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(30 * 60 * 1000)
  });
  if (!response.ok || !response.body) {
    throw new Error(`下载 ${modelId}/${file} 失败（HTTP ${response.status}）。`);
  }

  const total = Number(response.headers.get("content-length")) || 0;
  const tempPath = `${targetPath}.partial`;
  let downloaded = 0;
  let nextProgress = 10;
  const progress = new Transform({
    transform(chunk, _encoding, callback) {
      downloaded += chunk.length;
      if (total > 0 && downloaded >= total * nextProgress / 100) {
        console.log(`  ${Math.min(100, Math.floor(downloaded / total * 100))}%`);
        nextProgress += 10;
      }
      callback(null, chunk);
    }
  });

  try {
    await streamPipeline(response.body, progress, createWriteStream(tempPath));
    const info = await stat(tempPath);
    if (!info.size) throw new Error("下载结果为空。");
    await rm(targetPath, { force: true });
    await rename(tempPath, targetPath);
    return { path: file, size: info.size };
  } catch (error) {
    await rm(tempPath, { force: true });
    throw new Error(`下载模型文件失败：${modelId}/${file}：${error.message}`);
  }
}

async function writeManifest(models) {
  const tempPath = `${MANIFEST_PATH}.partial`;
  await writeFile(tempPath, `${JSON.stringify({
    schemaVersion: 1,
    models
  }, null, 2)}\n`);
  await rm(MANIFEST_PATH, { force: true });
  await rename(tempPath, MANIFEST_PATH);
}

async function prepareModel(spec, savedModel) {
  if (savedModel
      && savedModel.task === spec.task
      && savedModel.dtype === spec.dtype
      && savedModel.revision === MODEL_REVISION
      && savedModel.files?.length > 0) {
    const files = [...savedModel.files];
    for (let index = 0; index < files.length; index += 1) {
      if (!await isFileReady(spec.id, files[index])) {
        files[index] = await downloadFile(spec.id, files[index].path);
      }
    }
    return { ...spec, revision: MODEL_REVISION, files };
  }

  console.log(`正在分析模型 ${spec.id} 所需文件…`);
  const requiredFiles = await ModelRegistry.get_pipeline_files(spec.task, spec.id, {
    dtype: spec.dtype,
    device: "wasm"
  });
  if (!requiredFiles.length) throw new Error(`没有找到模型 ${spec.id} 所需文件。`);
  const files = [];
  for (const file of [...new Set(requiredFiles)]) {
    files.push(await downloadFile(spec.id, file));
  }
  return { ...spec, revision: MODEL_REVISION, files };
}

async function prepareModels() {
  await mkdir(MODEL_ROOT, { recursive: true });
  const previous = await readManifest();
  if (hasExpectedModels(previous)
      && (await getMissingFiles(previous)).length === 0) {
    console.log("Whisper 与 NLLB 模型已完整内置。");
    return;
  }

  const models = [];
  for (const spec of MODEL_SPECS) {
    const savedModel = previous?.models?.find((model) => model.id === spec.id);
    models.push(await prepareModel(spec, savedModel));
    await writeManifest(models);
  }

  await writeManifest(models);
  console.log("Whisper 与 NLLB 模型已准备好，将随桌面应用一起打包。");
}

prepareModels().catch((error) => {
  console.error(`准备内置模型失败：${error.message}`);
  process.exitCode = 1;
});
