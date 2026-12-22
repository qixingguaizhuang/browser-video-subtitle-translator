"use strict";

import { env, pipeline } from "@huggingface/transformers";
import { detectNllbSource } from "./languages.js";

const api = globalThis.browser ?? globalThis.chrome;
const status = document.getElementById("status");
const speechModel = "Xenova/whisper-tiny";
const translationModel = "Xenova/nllb-200-distilled-600M";
let modelsPromise;

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;
env.backends.onnx.wasm.wasmPaths = {
  mjs: api.runtime.getURL("assets/ort-wasm-simd-threaded.asyncify.mjs"),
  wasm: api.runtime.getURL("assets/ort-wasm-simd-threaded.asyncify.wasm")
};

function updateStatus(tabId, message) {
  status.textContent = message;
  if (tabId === undefined) return;
  api.tabs.sendMessage(tabId, { type: "engine-status", message }, () => {
    void api.runtime.lastError;
  });
}

function formatProgress(progress) {
  const file = progress.file?.split("/").pop() ?? "model file";
  if (Number.isFinite(progress.progress)) {
    return `Downloading ${file}: ${Math.round(progress.progress)}%`;
  }
  return `Loading ${file}…`;
}

async function createPipelines(tabId, device) {
  const options = {
    device,
    dtype: "q8",
    progress_callback: (progress) => updateStatus(tabId, formatProgress(progress))
  };
  updateStatus(tabId, device === "webgpu"
    ? "Loading local models on your GPU…"
    : "Loading local models on your CPU…");

  let transcriber;
  try {
    transcriber = await pipeline("automatic-speech-recognition", speechModel, options);
    const translator = await pipeline("translation", translationModel, options);
    return { transcriber, translator };
  } catch (error) {
    await transcriber?.dispose?.();
    throw error;
  }
}

function getPipelines(tabId) {
  if (!modelsPromise) {
    const preferredDevice = navigator.gpu ? "webgpu" : "wasm";
    modelsPromise = createPipelines(tabId, preferredDevice).catch(async (error) => {
      if (preferredDevice !== "webgpu") throw error;
      updateStatus(tabId, "GPU inference unavailable; retrying with the local CPU models…");
      return createPipelines(tabId, "wasm");
    });
    modelsPromise.catch(() => {
      modelsPromise = undefined;
    });
  }
  return modelsPromise;
}

async function decodeAudio(base64Audio) {
  const encoded = Uint8Array.from(atob(base64Audio), (character) => character.charCodeAt(0));
  const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  const OfflineAudioContextClass = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext;
  if (!AudioContextClass || !OfflineAudioContextClass) {
    throw new Error("This browser cannot decode recorded video audio for local transcription.");
  }

  const context = new AudioContextClass();
  try {
    const decoded = await context.decodeAudioData(encoded.buffer);
    const sampleRate = 16000;
    const frames = Math.ceil(decoded.duration * sampleRate);
    const offline = new OfflineAudioContextClass(1, frames, sampleRate);
    const mono = offline.createBuffer(1, decoded.length, decoded.sampleRate);
    const output = mono.getChannelData(0);
    for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
      const input = decoded.getChannelData(channel);
      for (let frame = 0; frame < input.length; frame += 1) {
        output[frame] += input[frame] / decoded.numberOfChannels;
      }
    }

    const source = offline.createBufferSource();
    source.buffer = mono;
    source.connect(offline.destination);
    source.start();
    const resampled = await offline.startRendering();
    return resampled.getChannelData(0);
  } finally {
    await context.close();
  }
}

async function transcribeAndTranslate(message, tabId) {
  updateStatus(tabId, "Preparing local models…");
  const { transcriber, translator } = await getPipelines(tabId);
  const samples = await decodeAudio(message.audio);
  updateStatus(tabId, "Recognizing speech locally…");
  const transcription = await transcriber(samples, { return_language: true });
  const text = transcription.text?.trim();
  if (!text) return "";

  const detectedLanguage = transcription.chunks?.find((chunk) => chunk.language)?.language;
  const sourceLanguage = message.settings.sourceLanguage === "auto"
    ? detectNllbSource(detectedLanguage)
    : message.settings.sourceLanguage;
  if (!sourceLanguage) {
    throw new Error("Could not detect the spoken language. Choose it in the extension popup and try again.");
  }
  if (sourceLanguage === message.settings.targetLanguage) return text;

  updateStatus(tabId, "Translating locally…");
  const translations = await translator(text, {
    src_lang: sourceLanguage,
    tgt_lang: message.settings.targetLanguage,
    max_new_tokens: 96,
    num_beams: 1
  });
  const translatedText = translations[0]?.translation_text?.trim();
  if (!translatedText) throw new Error("The local translation model returned no text.");
  return translatedText;
}

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "prepare-local-models") {
    getPipelines(sender.tab?.id)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type !== "local-transcribe-and-translate") return false;
  const tabId = sender.tab?.id;

  transcribeAndTranslate(message, tabId)
    .then((text) => {
      status.textContent = "Local models ready.";
      sendResponse({ ok: true, text });
    })
    .catch((error) => {
      updateStatus(tabId, `Error: ${error.message}`);
      sendResponse({ ok: false, error: error.message });
    });
  return true;
});
