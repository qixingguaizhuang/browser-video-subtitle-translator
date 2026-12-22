"use strict";

const path = require("node:path");
const {
  app,
  BrowserWindow,
  WebContentsView,
  dialog,
  ipcMain,
  net,
  protocol,
  safeStorage,
  shell
} = require("electron");
const { chmod, mkdir, readFile, writeFile } = require("node:fs/promises");
const { pathToFileURL } = require("node:url");

const BROWSER_TOP = 258;
const DEFAULT_PAGE_URL = "https://www.bilibili.com/";
const MAX_AUDIO_BASE64_CHARS = 15_000_000;
const DESKTOP_DIST_DIR = path.resolve(__dirname, "..", "dist", "desktop");
const MODEL_PAGE_URLS = {
  "Xenova/whisper-tiny": "https://huggingface.co/Xenova/whisper-tiny/tree/main",
  "Xenova/nllb-200-distilled-600M": "https://huggingface.co/Xenova/nllb-200-distilled-600M/tree/main"
};
const DEFAULT_SETTINGS = {
  provider: "local",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  captionStyle: { fontSize: 28, color: "#ffffff" },
  apiKeyEncrypted: ""
};

let mainWindow;
let browserView;
let modelDirectory;

protocol.registerSchemesAsPrivileged([{
  scheme: "app",
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true
  }
}]);

function registerDesktopProtocol() {
  protocol.handle("app", async (request) => {
    const url = new URL(request.url);
    if (url.host !== "bundle" || request.method !== "GET") {
      return new Response("Not found", { status: 404 });
    }

    let relativePath;
    try {
      relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html";
    } catch {
      return new Response("Not found", { status: 404 });
    }
    const isModelFile = relativePath.startsWith("user-models/");
    const root = isModelFile
      ? modelDirectory ?? path.join(app.getPath("userData"), "models")
      : DESKTOP_DIST_DIR;
    const resourcePath = isModelFile ? relativePath.slice("user-models/".length) : relativePath;
    const filePath = path.resolve(root, resourcePath);
    const fromRoot = path.relative(root, filePath);
    if (fromRoot.startsWith("..") || path.isAbsolute(fromRoot)) {
      return new Response("Forbidden", { status: 403 });
    }

    try {
      return await net.fetch(pathToFileURL(filePath).href);
    } catch (error) {
      console.error(`读取桌面资源失败（${relativePath}）：${error.message}`);
      return new Response("Not found", { status: 404 });
    }
  });
}

function settingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function defaultSettings() {
  return {
    ...DEFAULT_SETTINGS,
    modelDirectory: path.join(app.getPath("userData"), "models"),
    captionStyle: { ...DEFAULT_SETTINGS.captionStyle }
  };
}

async function readSettings() {
  try {
    const saved = JSON.parse(await readFile(settingsPath(), "utf8"));
    const defaults = defaultSettings();
    return {
      ...defaults,
      ...saved,
      modelDirectory: typeof saved.modelDirectory === "string" && path.isAbsolute(saved.modelDirectory)
        ? saved.modelDirectory
        : defaults.modelDirectory,
      captionStyle: normalizeCaptionStyle(saved.captionStyle ?? defaults.captionStyle),
      apiKeyEncrypted: typeof saved.apiKeyEncrypted === "string" ? saved.apiKeyEncrypted : ""
    };
  } catch (error) {
    if (error.code === "ENOENT") {
      return defaultSettings();
    }
    throw new Error(`读取设置失败：${error.message}`);
  }
}

function normalizeCaptionStyle(style) {
  const fontSize = Number(style?.fontSize);
  const color = typeof style?.color === "string" ? style.color : "";
  if (!Number.isFinite(fontSize) || fontSize < 14 || fontSize > 64 || !/^#[0-9a-f]{6}$/i.test(color)) {
    throw new Error("字幕字号或颜色无效。");
  }
  return { fontSize: Math.round(fontSize), color };
}

function toPublicSettings(settings) {
  return {
    provider: settings.provider,
    baseUrl: settings.baseUrl,
    model: settings.model,
    captionStyle: settings.captionStyle,
    hasApiKey: Boolean(settings.apiKeyEncrypted),
    modelDirectory: settings.modelDirectory
  };
}

async function writeSettings(settings) {
  const file = settingsPath();
  await writeFile(file, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  if (process.platform !== "win32") await chmod(file, 0o600);
}

function assertAppRenderer(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    throw new Error("未授权的应用页面请求。");
  }
}

function assertBrowserPage(event) {
  if (!browserView || event.sender !== browserView.webContents) {
    throw new Error("未授权的网页消息。");
  }
}

function normalizeBrowserUrl(value) {
  const input = String(value ?? "").trim();
  if (!input) {
    throw new Error("请输入网页地址。");
  }
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(input) ? input : `https://${input}`;
  const url = new URL(withScheme);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("为保护安全，只能打开 HTTP 或 HTTPS 网页。");
  }
  return url.href;
}

function isAllowedPageUrl(value) {
  try {
    return ["http:", "https:", "about:", "blob:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function isHttpUrl(value) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function layoutBrowser() {
  if (!mainWindow || !browserView || mainWindow.isDestroyed()) {
    return;
  }
  const [width, height] = mainWindow.getContentSize();
  browserView.setBounds({
    x: 0,
    y: BROWSER_TOP,
    width,
    height: Math.max(0, height - BROWSER_TOP)
  });
}

function sendToApp(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

function buildCaptureScript(style) {
  return `(() => {
    window.__subtitleDesktopCapture?.stop();
    const initialStyle = ${JSON.stringify(style)};
    const video = [...document.querySelectorAll("video")].find((item) => item.readyState >= 2)
      || document.querySelector("video");
    if (!video) return { ok: false, error: "当前网页中没有找到视频，请先打开并播放视频。" };
    const captureStream = video.captureStream || video.mozCaptureStream;
    if (!captureStream) return { ok: false, error: "当前视频不支持音频捕获。" };
    const sourceStream = captureStream.call(video);
    const audioTracks = sourceStream.getAudioTracks();
    if (!audioTracks.length) return { ok: false, error: "没有捕获到视频音轨，请确认视频正在播放且未受 DRM 保护。" };
    const audioStream = new MediaStream(audioTracks);
    const mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm", "audio/ogg"]
      .find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) return { ok: false, error: "此网页不支持可用的音频录制格式。" };

    const state = {
      running: true,
      seeking: false,
      epoch: 0,
      recorder: null,
      timer: null,
      style: initialStyle,
      host: null,
      caption: null,
      post(type, data = {}) {
        window.postMessage({ source: "subtitle-desktop-capture", type, epoch: this.epoch, ...data }, "*");
      },
      ensureOverlay() {
        if (this.host?.isConnected) return;
        const host = document.createElement("div");
        host.style.cssText = "all:initial;position:fixed;left:50%;bottom:8%;transform:translateX(-50%);z-index:2147483647;pointer-events:none;";
        const shadow = host.attachShadow({ mode: "open" });
        shadow.innerHTML = '<style>:host{all:initial}.wrap{display:flex;flex-direction:column;align-items:center;gap:6px;font-family:Arial,sans-serif}.move{pointer-events:auto;border:0;border-radius:5px;padding:3px 9px;background:rgba(0,0,0,.68);color:#fff;font-size:12px;cursor:move}.caption{padding:5px 12px;border-radius:6px;background:rgba(0,0,0,.72);font-weight:600;line-height:1.35;text-align:center;text-shadow:0 1px 2px #000;white-space:pre-wrap;max-width:80vw}</style><div class="wrap"><button class="move" type="button">拖动字幕</button><div class="caption"></div></div>';
        this.host = host;
        this.caption = shadow.querySelector(".caption");
        const move = shadow.querySelector(".move");
        let offsetX = 0;
        let offsetY = 0;
        move.addEventListener("pointerdown", (event) => {
          const rect = host.getBoundingClientRect();
          offsetX = event.clientX - rect.left;
          offsetY = event.clientY - rect.top;
          host.style.left = rect.left + "px";
          host.style.top = rect.top + "px";
          host.style.bottom = "auto";
          host.style.transform = "none";
          move.setPointerCapture(event.pointerId);
        });
        move.addEventListener("pointermove", (event) => {
          if (!move.hasPointerCapture(event.pointerId)) return;
          host.style.left = Math.max(0, event.clientX - offsetX) + "px";
          host.style.top = Math.max(0, event.clientY - offsetY) + "px";
        });
        document.documentElement.appendChild(host);
        this.setStyle(this.style);
      },
      setStyle(nextStyle) {
        this.style = nextStyle;
        if (this.caption) {
          this.caption.style.fontSize = nextStyle.fontSize + "px";
          this.caption.style.color = nextStyle.color;
        }
      },
      show(text) {
        this.ensureOverlay();
        this.caption.textContent = text;
      },
      clear() {
        if (this.caption) this.caption.textContent = "";
      },
      startSegment() {
        if (!this.running || this.seeking || (this.recorder && this.recorder.state !== "inactive")) return;
        const segmentEpoch = this.epoch;
        const recorder = new MediaRecorder(audioStream, { mimeType });
        const chunks = [];
        this.recorder = recorder;
        recorder.addEventListener("dataavailable", (event) => {
          if (event.data.size) chunks.push(event.data);
        });
        recorder.addEventListener("stop", () => {
          if (this.recorder === recorder) this.recorder = null;
          if (chunks.length && segmentEpoch === this.epoch && !this.seeking) {
            const reader = new FileReader();
            reader.onload = () => {
              if (segmentEpoch !== this.epoch || !this.running) return;
              const encoded = String(reader.result).split(",", 2)[1];
              if (encoded) this.post("audio", { audio: encoded, mimeType });
            };
            reader.onerror = () => this.post("error", { message: "读取录音片段失败。" });
            reader.readAsDataURL(new Blob(chunks, { type: mimeType }));
          }
          if (this.running && !this.seeking) this.startSegment();
        }, { once: true });
        recorder.start();
        this.timer = setTimeout(() => {
          if (recorder.state === "recording") recorder.stop();
        }, 6000);
      },
      handleSeeking() {
        this.epoch += 1;
        this.seeking = true;
        clearTimeout(this.timer);
        this.clear();
        this.post("seek");
        if (this.recorder?.state === "recording") this.recorder.stop();
      },
      handleSeeked() {
        this.seeking = false;
        this.startSegment();
      },
      stop() {
        this.running = false;
        clearTimeout(this.timer);
        video.removeEventListener("seeking", this.onSeeking);
        video.removeEventListener("seeked", this.onSeeked);
        if (this.recorder?.state === "recording") this.recorder.stop();
        for (const track of sourceStream.getTracks()) track.stop();
        this.host?.remove();
        this.host = null;
        this.caption = null;
      }
    };
    state.onSeeking = () => state.handleSeeking();
    state.onSeeked = () => state.handleSeeked();
    window.__subtitleDesktopCapture = state;
    state.ensureOverlay();
    video.addEventListener("seeking", state.onSeeking);
    video.addEventListener("seeked", state.onSeeked);
    state.startSegment();
    return { ok: true };
  })()`;
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 920,
    minHeight: 640,
    title: "浏览器视频字幕翻译",
    webPreferences: {
      preload: path.join(__dirname, "app-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  browserView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, "browser-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: "persist:video-browser"
    }
  });
  mainWindow.contentView.addChildView(browserView);
  layoutBrowser();
  mainWindow.on("resize", layoutBrowser);

  browserView.webContents.setWindowOpenHandler(({ url }) => {
    if (isHttpUrl(url)) {
      void browserView.webContents.loadURL(url).catch((error) => {
        sendToApp("browser:status", { message: `打开链接失败：${error.message}` });
      });
    }
    return { action: "deny" };
  });
  browserView.webContents.on("will-navigate", (event, url) => {
    if (!isAllowedPageUrl(url)) event.preventDefault();
  });
  browserView.webContents.on("will-redirect", (event, url) => {
    if (!isAllowedPageUrl(url)) event.preventDefault();
  });
  const reportNavigation = (_event, url) => {
    sendToApp("browser:status", {
      url,
      title: browserView.webContents.getTitle(),
      message: "网页已加载。视频更换后请重新开始识别。"
    });
  };
  browserView.webContents.on("did-navigate", (event, url) => {
    reportNavigation(event, url);
    sendToApp("capture:status", { active: false });
  });
  browserView.webContents.on("did-navigate-in-page", reportNavigation);
  browserView.webContents.on("did-fail-load", (_event, errorCode, errorDescription) => {
    if (errorCode !== -3) {
      sendToApp("browser:status", { message: `网页加载失败：${errorDescription}` });
    }
  });

  mainWindow.on("closed", () => {
    browserView?.webContents.close();
    browserView = null;
    mainWindow = null;
  });

  await mainWindow.loadURL("app://bundle/index.html");
  await browserView.webContents.loadURL(DEFAULT_PAGE_URL).catch((error) => {
    sendToApp("browser:status", { message: `默认网页无法加载：${error.message}` });
  });
}

ipcMain.handle("app:get-settings", async (event) => {
  assertAppRenderer(event);
  return toPublicSettings(await readSettings());
});

ipcMain.handle("app:save-settings", async (event, input) => {
  assertAppRenderer(event);
  const existing = await readSettings();
  const provider = input?.provider;
  if (!["local", "openai-compatible"].includes(provider)) {
    throw new Error("请选择有效的翻译方式。");
  }
  const baseUrl = String(input?.baseUrl ?? existing.baseUrl).trim();
  const model = String(input?.model ?? existing.model).trim();
  if (model.length > 200) throw new Error("模型名称过长。");
  const parsedBaseUrl = new URL(baseUrl);
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(parsedBaseUrl.hostname);
  if (!["http:", "https:"].includes(parsedBaseUrl.protocol)
      || (parsedBaseUrl.protocol !== "https:" && !localHost)
      || parsedBaseUrl.username
      || parsedBaseUrl.password
      || parsedBaseUrl.search
      || parsedBaseUrl.hash) {
    throw new Error("API 地址必须使用 HTTPS；本机服务可使用 HTTP。");
  }
  if (provider === "openai-compatible" && !model) {
    throw new Error("请输入第三方 API 的模型名称。");
  }

  let apiKeyEncrypted = existing.apiKeyEncrypted;
  if (input?.clearApiKey === true) {
    apiKeyEncrypted = "";
  } else if (typeof input?.apiKey === "string" && input.apiKey.trim()) {
    if (input.apiKey.length > 4096) throw new Error("API 密钥过长。");
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("当前系统未提供安全密钥存储，无法保存 API 密钥。");
    }
    apiKeyEncrypted = safeStorage.encryptString(input.apiKey.trim()).toString("base64");
  }

  const settings = {
    provider,
    baseUrl,
    model,
    modelDirectory: existing.modelDirectory,
    captionStyle: normalizeCaptionStyle(input?.captionStyle ?? existing.captionStyle),
    apiKeyEncrypted
  };
  await writeSettings(settings);
  return toPublicSettings(settings);
});

ipcMain.handle("app:choose-model-directory", async (event) => {
  assertAppRenderer(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "选择包含 Xenova 模型文件夹的目录",
    properties: ["openDirectory", "createDirectory"]
  });
  if (result.canceled || !result.filePaths[0]) return null;

  const settings = await readSettings();
  settings.modelDirectory = path.resolve(result.filePaths[0]);
  await writeSettings(settings);
  modelDirectory = settings.modelDirectory;
  return toPublicSettings(settings);
});

ipcMain.handle("app:open-model-directory", async (event) => {
  assertAppRenderer(event);
  const settings = await readSettings();
  await mkdir(settings.modelDirectory, { recursive: true });
  const error = await shell.openPath(settings.modelDirectory);
  if (error) throw new Error(`打开模型目录失败：${error}`);
  return settings.modelDirectory;
});

ipcMain.handle("app:open-model-page", async (event, modelId) => {
  assertAppRenderer(event);
  const url = MODEL_PAGE_URLS[modelId];
  if (!url) throw new Error("不支持的模型下载地址。");
  await shell.openExternal(url);
});

ipcMain.handle("browser:navigate", async (event, value) => {
  assertAppRenderer(event);
  if (!browserView) throw new Error("浏览器页面尚未准备好。");
  const url = normalizeBrowserUrl(value);
  await browserView.webContents.loadURL(url);
  return url;
});

ipcMain.handle("browser:history", (event, direction) => {
  assertAppRenderer(event);
  if (!browserView) return;
  if (direction === "back" && browserView.webContents.canGoBack()) browserView.webContents.goBack();
  if (direction === "forward" && browserView.webContents.canGoForward()) browserView.webContents.goForward();
});

ipcMain.handle("browser:reload", (event) => {
  assertAppRenderer(event);
  browserView?.webContents.reload();
});

ipcMain.handle("capture:start", async (event) => {
  assertAppRenderer(event);
  if (!browserView) throw new Error("浏览器页面尚未准备好。");
  const { captionStyle } = await readSettings();
  const result = await browserView.webContents.executeJavaScript(buildCaptureScript(captionStyle), true);
  if (!result?.ok) throw new Error(result?.error ?? "无法启动网页音频捕获。");
  sendToApp("capture:status", { active: true });
  return result;
});

ipcMain.handle("capture:stop", async (event) => {
  assertAppRenderer(event);
  if (browserView) {
    await browserView.webContents.executeJavaScript(
      "window.__subtitleDesktopCapture?.stop(); window.__subtitleDesktopCapture = null;"
    );
  }
  sendToApp("capture:status", { active: false });
});

ipcMain.handle("caption:show", async (event, text) => {
  assertAppRenderer(event);
  if (typeof text !== "string" || text.length > 4000 || !browserView) return;
  await browserView.webContents.executeJavaScript(
    `window.__subtitleDesktopCapture?.show(${JSON.stringify(text)});`
  );
});

ipcMain.handle("caption:clear", async (event) => {
  assertAppRenderer(event);
  if (browserView) {
    await browserView.webContents.executeJavaScript("window.__subtitleDesktopCapture?.clear();");
  }
});

ipcMain.handle("caption:set-style", async (event, input) => {
  assertAppRenderer(event);
  const style = normalizeCaptionStyle(input);
  if (browserView) {
    await browserView.webContents.executeJavaScript(
      `window.__subtitleDesktopCapture?.setStyle(${JSON.stringify(style)});`
    );
  }
});

ipcMain.handle("translation:remote", async (event, request) => {
  assertAppRenderer(event);
  const settings = await readSettings();
  if (settings.provider !== "openai-compatible") {
    throw new Error("当前翻译方式不是第三方 API。");
  }
  if (!settings.apiKeyEncrypted || !safeStorage.isEncryptionAvailable()) {
    throw new Error("请先在设置中保存有效的 API 密钥。");
  }
  const source = String(request?.source ?? "").slice(0, 30);
  const target = String(request?.target ?? "").slice(0, 30);
  const text = String(request?.text ?? "").trim();
  if (!text || text.length > 4000) throw new Error("待翻译文本为空或过长。");

  const endpoint = new URL(settings.baseUrl);
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (!["https:", "http:"].includes(endpoint.protocol)
      || (endpoint.protocol !== "https:" && !localHost)
      || endpoint.username
      || endpoint.password
      || endpoint.search
      || endpoint.hash) {
    throw new Error("保存的 API 地址不安全，请重新设置。");
  }
  const pathName = endpoint.pathname.replace(/\/+$/, "");
  endpoint.pathname = pathName.endsWith("/chat/completions")
    ? pathName
    : `${pathName}/chat/completions`;
  const apiKey = safeStorage.decryptString(Buffer.from(settings.apiKeyEncrypted, "base64"));
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: settings.model,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content: `将输入内容从${source}翻译成${target}。只输出译文，不要解释，不要添加引号。`
        },
        { role: "user", content: text }
      ]
    }),
    redirect: "error",
    signal: AbortSignal.timeout(60000)
  });
  if (!response.ok) {
    throw new Error(`第三方翻译服务请求失败（HTTP ${response.status}）。`);
  }
  const result = await response.json();
  const content = result?.choices?.[0]?.message?.content;
  const translated = Array.isArray(content)
    ? content.map((item) => item?.text ?? "").join("")
    : content;
  if (typeof translated !== "string" || !translated.trim()) {
    throw new Error("第三方翻译服务没有返回译文。");
  }
  return translated.trim();
});

ipcMain.on("browser:capture-event", (event, payload) => {
  assertBrowserPage(event);
  if (!payload || !Number.isSafeInteger(payload.epoch)) return;
  if (payload.type === "seek") {
    sendToApp("capture:seek", { epoch: payload.epoch });
  } else if (payload.type === "audio"
      && typeof payload.audio === "string"
      && payload.audio.length <= MAX_AUDIO_BASE64_CHARS) {
    sendToApp("capture:audio", {
      epoch: payload.epoch,
      audio: payload.audio,
      mimeType: typeof payload.mimeType === "string" ? payload.mimeType.slice(0, 100) : ""
    });
  } else if (payload.type === "error" && typeof payload.message === "string") {
    sendToApp("browser:status", { message: payload.message.slice(0, 300) });
  }
});

app.whenReady().then(async () => {
  modelDirectory = (await readSettings()).modelDirectory;
  registerDesktopProtocol();
  await createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow().catch((error) => dialog.showErrorBox("启动失败", error.message));
    }
  });
}).catch((error) => {
  dialog.showErrorBox("启动失败", error.message);
  app.quit();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
