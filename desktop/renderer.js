import { env, pipeline } from "@huggingface/transformers";
import { detectNllbSource } from "../languages.js";

const SPEECH_MODEL = "Xenova/whisper-tiny";
const TRANSLATION_MODEL = "Xenova/nllb-200-distilled-600M";
const languageNames = {
  eng_Latn: "英语",
  zho_Hans: "简体中文",
  jpn_Jpan: "日语",
  kor_Hang: "韩语",
  fra_Latn: "法语",
  deu_Latn: "德语",
  spa_Latn: "西班牙语",
  rus_Cyrl: "俄语"
};
const element = (id) => document.getElementById(id);
const api = window.subtitleApp;

env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = new URL("./user-models/", window.location.href).href;
env.useBrowserCache = false;
env.backends.onnx.wasm.wasmPaths = {
  mjs: new URL("./assets/ort-wasm-simd-threaded.asyncify.mjs", window.location.href).href,
  wasm: new URL("./assets/ort-wasm-simd-threaded.asyncify.wasm", window.location.href).href
};

let settings;
let captureActive = false;
let currentEpoch = 0;
let audioQueue = [];
let processingAudio = false;
const modelPromises = new Map();

function setStatus(message) {
  element("status").textContent = message;
}

function selectedStyle() {
  const fontSize = Number(element("fontSize").value);
  return {
    fontSize: Math.min(64, Math.max(14, Number.isFinite(fontSize) ? fontSize : 28)),
    color: element("captionColor").value
  };
}

function updateProviderFields() {
  element("apiFields").hidden = element("provider").value !== "openai-compatible";
}

function progressMessage(progress) {
  const file = progress.file?.split("/").pop() ?? "模型文件";
  if (Number.isFinite(progress.progress)) {
    setStatus(`正在下载 ${file}：${Math.round(progress.progress)}%`);
  } else {
    setStatus(`正在加载 ${file}…`);
  }
}

async function createPipelines(provider, device) {
  const options = {
    device,
    dtype: "q8",
    progress_callback: progressMessage
  };
  setStatus(device === "webgpu"
    ? "正在使用 GPU 加载本地语音识别模型…"
    : "正在使用 CPU 加载本地语音识别模型…");

  let transcriber;
  try {
    transcriber = await pipeline("automatic-speech-recognition", SPEECH_MODEL, options);
    const translator = provider === "local"
      ? await pipeline("translation", TRANSLATION_MODEL, options)
      : null;
    return { transcriber, translator };
  } catch (error) {
    await transcriber?.dispose?.();
    throw error;
  }
}

function getPipelines(provider) {
  if (!modelPromises.has(provider)) {
    const preferredDevice = navigator.gpu ? "webgpu" : "wasm";
    const promise = createPipelines(provider, preferredDevice).catch((error) => {
      if (preferredDevice === "webgpu") {
        setStatus("GPU 推理不可用，正在改用 CPU 模型重试…");
        return createPipelines(provider, "wasm");
      }
      throw error;
    });
    modelPromises.set(provider, promise);
    promise.catch(() => modelPromises.delete(provider));
  }
  return modelPromises.get(provider);
}

async function decodeAudio(base64Audio) {
  const encoded = Uint8Array.from(atob(base64Audio), (character) => character.charCodeAt(0));
  const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  const OfflineAudioContextClass = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext;
  if (!AudioContextClass || !OfflineAudioContextClass) {
    throw new Error("此环境无法解码录制的视频音频。");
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

async function translateText(text, sourceLanguage, targetLanguage, translator) {
  if (sourceLanguage === targetLanguage) return text;
  const source = languageNames[sourceLanguage] ?? "原语言";
  const target = languageNames[targetLanguage] ?? "目标语言";
  if (settings.provider === "openai-compatible") {
    return api.translateRemotely({ text, source, target });
  }

  const translations = await translator(text, {
    src_lang: sourceLanguage,
    tgt_lang: targetLanguage,
    max_new_tokens: 96,
    num_beams: 1
  });
  const translated = translations[0]?.translation_text?.trim();
  if (!translated) throw new Error("本地翻译模型未返回文本。");
  return translated;
}

async function processAudioQueue() {
  if (processingAudio) return;
  processingAudio = true;
  try {
    while (captureActive && audioQueue.length) {
      const segment = audioQueue.shift();
      if (segment.epoch !== currentEpoch) continue;
      try {
        const { transcriber, translator } = await getPipelines(settings.provider);
        const samples = await decodeAudio(segment.audio);
        if (!captureActive || segment.epoch !== currentEpoch) continue;

        setStatus("正在本地识别语音…");
        const result = await transcriber(samples, { return_language: true });
        const text = result.text?.trim();
        if (!text || !captureActive || segment.epoch !== currentEpoch) continue;

        const detected = result.chunks?.find((chunk) => chunk.language)?.language;
        const sourceLanguage = element("sourceLanguage").value === "auto"
          ? detectNllbSource(detected)
          : element("sourceLanguage").value;
        if (!sourceLanguage) {
          throw new Error("无法识别语音语言，请手动选择识别语言后重试。");
        }

        setStatus(settings.provider === "local" ? "正在本地翻译…" : "正在请求第三方翻译…");
        const translated = await translateText(
          text,
          sourceLanguage,
          element("targetLanguage").value,
          translator
        );
        if (!captureActive || segment.epoch !== currentEpoch) continue;

        await api.showCaption(translated);
        setStatus(`实时翻译中 · ${languageNames[sourceLanguage] ?? sourceLanguage} → ${languageNames[element("targetLanguage").value]}`);
      } catch (error) {
        if (captureActive && segment.epoch === currentEpoch) {
          setStatus(`处理音频失败：${error.message}`);
        }
      }
    }
  } finally {
    processingAudio = false;
    if (captureActive && audioQueue.length) void processAudioQueue();
  }
}

async function saveSettings({ includeKey = false, clearKey = false } = {}) {
  const input = {
    provider: element("provider").value,
    baseUrl: element("baseUrl").value.trim(),
    model: element("model").value.trim(),
    captionStyle: selectedStyle(),
    apiKey: includeKey ? element("apiKey").value : ""
  };
  if (clearKey) input.clearApiKey = true;
  settings = await api.saveSettings(input);
  if (includeKey) {
    element("apiKey").value = "";
    element("apiKey").placeholder = settings.hasApiKey
      ? "密钥已安全保存；留空可保留现有密钥"
      : "请输入 API 密钥";
  }
  return settings;
}

async function startTranslation() {
  if (captureActive) return;
  element("startButton").disabled = true;
  setStatus("正在保存设置并准备本地模型…");
  try {
    settings = await saveSettings({ includeKey: true });
    if (settings.provider === "openai-compatible" && !settings.hasApiKey) {
      throw new Error("请先输入并保存第三方 API 密钥。");
    }
    await getPipelines(settings.provider);
    currentEpoch = 0;
    audioQueue = [];
    captureActive = true;
    await api.startCapture();
    element("stopButton").disabled = false;
    setStatus("已开始实时翻译。播放视频以显示字幕。");
  } catch (error) {
    captureActive = false;
    element("startButton").disabled = false;
    element("stopButton").disabled = true;
    const hint = settings.provider === "local"
      ? "请确认已下载 Whisper 和 NLLB 模型，并选择包含 Xenova 子目录的模型目录。"
      : "第三方 API 模式也需要本地 Whisper 模型，请确认已选择模型目录。";
    setStatus(`无法开始：${error.message} ${hint}`);
  }
}

async function stopTranslation() {
  captureActive = false;
  audioQueue = [];
  element("startButton").disabled = false;
  element("stopButton").disabled = true;
  await api.stopCapture();
  setStatus("实时翻译已停止。");
}

async function initialize() {
  settings = await api.getSettings();
  element("provider").value = settings.provider;
  element("baseUrl").value = settings.baseUrl;
  element("model").value = settings.model;
  element("fontSize").value = settings.captionStyle.fontSize;
  element("captionColor").value = settings.captionStyle.color;
  element("modelDirectory").value = settings.modelDirectory;
  element("apiKey").placeholder = settings.hasApiKey
    ? "密钥已安全保存；留空可保留现有密钥"
    : "请输入 API 密钥";
  element("addressInput").value = "https://www.bilibili.com/";
  updateProviderFields();
}

element("addressForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const url = await api.navigate(element("addressInput").value);
    element("addressInput").value = url;
  } catch (error) {
    setStatus(`无法打开网页：${error.message}`);
  }
});

element("backButton").addEventListener("click", () => void api.goBack());
element("forwardButton").addEventListener("click", () => void api.goForward());
element("reloadButton").addEventListener("click", () => void api.reload());
element("provider").addEventListener("change", updateProviderFields);
element("startButton").addEventListener("click", () => void startTranslation());
element("stopButton").addEventListener("click", () => {
  void stopTranslation().catch((error) => setStatus(`停止失败：${error.message}`));
});
element("saveButton").addEventListener("click", async () => {
  try {
    await saveSettings({ includeKey: true });
    setStatus("设置已保存。");
  } catch (error) {
    setStatus(`保存设置失败：${error.message}`);
  }
});
element("clearKeyButton").addEventListener("click", async () => {
  try {
    settings = await saveSettings({ clearKey: true });
    element("apiKey").value = "";
    element("apiKey").placeholder = "请输入 API 密钥";
    setStatus("已清除保存的 API 密钥。");
  } catch (error) {
    setStatus(`清除密钥失败：${error.message}`);
  }
});

element("chooseModelDirectory").addEventListener("click", async () => {
  try {
    const result = await api.chooseModelDirectory();
    if (!result) return;
    settings = result;
    element("modelDirectory").value = settings.modelDirectory;
    modelPromises.clear();
    setStatus("模型目录已更新。请确认目录中包含对应模型文件。");
  } catch (error) {
    setStatus(`选择模型目录失败：${error.message}`);
  }
});

element("openModelDirectory").addEventListener("click", async () => {
  try {
    await api.openModelDirectory();
  } catch (error) {
    setStatus(`打开模型目录失败：${error.message}`);
  }
});

element("whisperModelLink").addEventListener("click", async () => {
  try {
    await api.openModelPage("Xenova/whisper-tiny");
  } catch (error) {
    setStatus(`打开 Whisper 下载页失败：${error.message}`);
  }
});

element("nllbModelLink").addEventListener("click", async () => {
  try {
    await api.openModelPage("Xenova/nllb-200-distilled-600M");
  } catch (error) {
    setStatus(`打开 NLLB 下载页失败：${error.message}`);
  }
});

for (const control of [element("fontSize"), element("captionColor")]) {
  control.addEventListener("change", async () => {
    try {
      const style = selectedStyle();
      await api.setCaptionStyle(style);
      settings = await saveSettings();
    } catch (error) {
      setStatus(`更新字幕样式失败：${error.message}`);
    }
  });
}

api.onAudio((segment) => {
  if (!captureActive || segment.epoch !== currentEpoch) return;
  if (audioQueue.length >= 4) {
    audioQueue.shift();
    setStatus("处理速度较慢，已跳过较旧的音频片段。");
  }
  audioQueue.push(segment);
  void processAudioQueue();
});

api.onSeek(({ epoch }) => {
  currentEpoch = epoch;
  audioQueue = [];
  void api.clearCaption().catch((error) => setStatus(`清除旧字幕失败：${error.message}`));
  if (captureActive) setStatus("检测到视频跳转，已从新位置继续识别。");
});

api.onBrowserStatus((status) => {
  if (status.url) element("addressInput").value = status.url;
  if (status.message) setStatus(status.message);
});

api.onCaptureStatus(({ active }) => {
  if (active) {
    captureActive = true;
    element("startButton").disabled = true;
    element("stopButton").disabled = false;
  } else if (captureActive) {
    captureActive = false;
    audioQueue = [];
    element("startButton").disabled = false;
    element("stopButton").disabled = true;
    setStatus("网页已切换，请重新开始识别。");
  }
});

void initialize().catch((error) => setStatus(`初始化失败：${error.message}`));
