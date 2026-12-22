"use strict";

const api = globalThis.browser ?? globalThis.chrome;
const SEGMENT_DURATION_MS = 6000;
const DEFAULT_CAPTION_STYLE = { fontSize: 24, color: "#ffffff" };
let activeSession;
let subtitleHost;
let subtitleText;
let subtitleControls;
let subtitleSizeLabel;
let subtitleColorInput;
let statusText;
let hideTimer;
let captionStyle = { ...DEFAULT_CAPTION_STYLE };

function normalizeCaptionStyle(style = {}) {
  const fontSize = Number(style.fontSize);
  return {
    fontSize: Number.isFinite(fontSize) ? Math.max(16, Math.min(48, fontSize)) : DEFAULT_CAPTION_STYLE.fontSize,
    color: /^#[0-9a-f]{6}$/i.test(style.color) ? style.color : DEFAULT_CAPTION_STYLE.color
  };
}

function applyCaptionStyle(style) {
  captionStyle = normalizeCaptionStyle(style);
  if (subtitleText) {
    subtitleText.style.fontSize = `${captionStyle.fontSize}px`;
    subtitleText.style.color = captionStyle.color;
  }
  if (subtitleSizeLabel) subtitleSizeLabel.textContent = `${captionStyle.fontSize}px`;
  if (subtitleColorInput) subtitleColorInput.value = captionStyle.color;
}

function saveCaptionStyle() {
  api.storage.local.set({ captionStyle }, () => {
    const error = api.runtime.lastError;
    if (error) showOverlay(`无法保存字幕样式：${error.message}`, true);
  });
}

function showOverlay(message, isError = false) {
  if (!document.documentElement) return;
  if (!subtitleHost) {
    subtitleHost = document.createElement("div");
    subtitleHost.style.cssText = "all:initial;position:fixed;z-index:2147483647;left:50%;bottom:12%;transform:translateX(-50%);pointer-events:none;";
    const shadow = subtitleHost.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      .caption { max-width:min(82vw,1000px); padding:10px 18px; border-radius:8px;
        background:rgba(0,0,0,.82); font:600 24px/1.4 system-ui,sans-serif;
        text-align:center; text-shadow:0 1px 2px #000; overflow-wrap:anywhere; }
      .error { background:rgba(130,20,20,.92); font-size:16px; }
      .controls { display:flex; align-items:center; justify-content:center; gap:6px;
        width:max-content; max-width:90vw; margin:0 auto 6px; padding:4px 7px;
        border-radius:8px; color:#fff; background:rgba(0,0,0,.78);
        font:12px/1 system-ui,sans-serif; pointer-events:auto; user-select:none; }
      .controls button { min-width:26px; height:24px; padding:0 6px; border:0;
        border-radius:4px; color:#fff; background:rgba(255,255,255,.18);
        font:600 13px/1 system-ui,sans-serif; cursor:pointer; }
      .controls button:hover { background:rgba(255,255,255,.32); }
      .drag-handle { cursor:move !important; touch-action:none; }
      .size-label { min-width:34px; text-align:center; }
      .color-input { width:26px; height:24px; padding:0; border:0;
        background:transparent; cursor:pointer; }
      .caption { pointer-events:none; }
    `;
    subtitleControls = document.createElement("div");
    subtitleControls.className = "controls";
    const dragHandle = document.createElement("button");
    dragHandle.type = "button";
    dragHandle.className = "drag-handle";
    dragHandle.textContent = "拖动";
    dragHandle.title = "拖动以移动字幕条";
    dragHandle.setAttribute("aria-label", "拖动以移动字幕条");
    const decreaseButton = document.createElement("button");
    decreaseButton.type = "button";
    decreaseButton.textContent = "A-";
    decreaseButton.title = "缩小字幕字号";
    decreaseButton.setAttribute("aria-label", "缩小字幕字号");
    subtitleSizeLabel = document.createElement("span");
    subtitleSizeLabel.className = "size-label";
    const increaseButton = document.createElement("button");
    increaseButton.type = "button";
    increaseButton.textContent = "A+";
    increaseButton.title = "放大字幕字号";
    increaseButton.setAttribute("aria-label", "放大字幕字号");
    subtitleColorInput = document.createElement("input");
    subtitleColorInput.type = "color";
    subtitleColorInput.className = "color-input";
    subtitleColorInput.title = "字幕文字颜色";
    subtitleColorInput.setAttribute("aria-label", "字幕文字颜色");

    subtitleText = document.createElement("div");
    subtitleText.className = "caption";
    applyCaptionStyle(captionStyle);
    decreaseButton.addEventListener("click", () => {
      applyCaptionStyle({ ...captionStyle, fontSize: captionStyle.fontSize - 2 });
      saveCaptionStyle();
    });
    increaseButton.addEventListener("click", () => {
      applyCaptionStyle({ ...captionStyle, fontSize: captionStyle.fontSize + 2 });
      saveCaptionStyle();
    });
    subtitleColorInput.addEventListener("input", () => {
      applyCaptionStyle({ ...captionStyle, color: subtitleColorInput.value });
    });
    subtitleColorInput.addEventListener("change", () => {
      saveCaptionStyle();
    });

    let dragOffsetX = 0;
    let dragOffsetY = 0;
    dragHandle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const rect = subtitleHost.getBoundingClientRect();
      dragOffsetX = event.clientX - rect.left;
      dragOffsetY = event.clientY - rect.top;
      subtitleHost.style.left = `${rect.left}px`;
      subtitleHost.style.top = `${rect.top}px`;
      subtitleHost.style.bottom = "auto";
      subtitleHost.style.transform = "none";
      dragHandle.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    dragHandle.addEventListener("pointermove", (event) => {
      if (!dragHandle.hasPointerCapture(event.pointerId)) return;
      const rect = subtitleHost.getBoundingClientRect();
      const maxLeft = Math.max(0, window.innerWidth - rect.width);
      const maxTop = Math.max(0, window.innerHeight - rect.height);
      const left = Math.max(0, Math.min(maxLeft, event.clientX - dragOffsetX));
      const top = Math.max(0, Math.min(maxTop, event.clientY - dragOffsetY));
      subtitleHost.style.left = `${left}px`;
      subtitleHost.style.top = `${top}px`;
    });
    const stopDragging = (event) => {
      if (dragHandle.hasPointerCapture(event.pointerId)) {
        dragHandle.releasePointerCapture(event.pointerId);
      }
    };
    dragHandle.addEventListener("pointerup", stopDragging);
    dragHandle.addEventListener("pointercancel", stopDragging);
    subtitleControls.addEventListener("click", (event) => event.stopPropagation());
    subtitleControls.addEventListener("pointerdown", (event) => event.stopPropagation());
    subtitleControls.append(dragHandle, decreaseButton, subtitleSizeLabel, increaseButton, subtitleColorInput);

    statusText = document.createElement("div");
    statusText.className = "caption";
    statusText.style.display = "none";
    shadow.append(style, subtitleControls, subtitleText, statusText);
    document.documentElement.append(subtitleHost);
  }

  clearTimeout(hideTimer);
  if (isError) {
    statusText.textContent = message;
    statusText.classList.add("error");
    statusText.style.display = "block";
    subtitleText.style.display = "none";
    hideTimer = setTimeout(() => {
      statusText.style.display = "none";
      subtitleText.style.display = "";
    }, 8000);
    return;
  }
  subtitleText.textContent = message;
  subtitleText.style.display = "";
  statusText.style.display = "none";
  hideTimer = setTimeout(() => {
    subtitleText.textContent = "";
  }, 6500);
}

function clearOverlay() {
  clearTimeout(hideTimer);
  subtitleHost?.remove();
  subtitleHost = undefined;
  subtitleText = undefined;
  subtitleControls = undefined;
  subtitleSizeLabel = undefined;
  subtitleColorInput = undefined;
  statusText = undefined;
}

function findVideo() {
  const videos = [...document.querySelectorAll("video")];
  return videos.find((video) => !video.paused && !video.ended && video.readyState >= 2) ??
    videos.find((video) => video.readyState >= 2);
}

function sendForTranslation(settings, blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("无法读取录制的音频。"));
    reader.onload = () => {
      const audio = String(reader.result).split(",", 2)[1];
      api.runtime.sendMessage(
        { type: "local-transcribe-and-translate", settings, audio },
        (response) => {
          const error = api.runtime.lastError;
          if (error) reject(new Error(error.message));
          else if (!response?.ok) reject(new Error(response?.error ?? "本地语音识别失败。"));
          else resolve(response.text);
        }
      );
    };
    reader.readAsDataURL(blob);
  });
}

function prepareModels() {
  return new Promise((resolve, reject) => {
    api.runtime.sendMessage({ type: "prepare-local-models" }, (response) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else if (!response?.ok) reject(new Error(response?.error ?? "无法加载本地模型。"));
      else resolve();
    });
  });
}

function chooseMimeType() {
  const candidates = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm", "audio/ogg"];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
}

function captureAudio(video) {
  const capture = video.captureStream ?? video.mozCaptureStream;
  if (!capture) throw new Error("此浏览器不支持从视频中捕获音频。");
  const source = capture.call(video);
  const tracks = source.getAudioTracks();
  if (!tracks.length) {
    source.getTracks().forEach((track) => track.stop());
    throw new Error("未找到可用音轨。播放器可能禁止捕获音频，或视频已静音。");
  }
  return { stream: new MediaStream(tracks), source };
}

function endSession(session) {
  session.running = false;
  clearTimeout(session.segmentTimer);
  if (session.recorder?.state === "recording") session.recorder.stop();
  session.seekResolve?.();
  session.queue.length = 0;
  if (activeSession === session) activeSession = undefined;
}

function waitForSeeked(video, session) {
  if (!session.seeking && !video.seeking) return Promise.resolve();
  return new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      video.removeEventListener("seeked", finish);
      if (session.seekResolve === finish) session.seekResolve = undefined;
      resolve();
    };
    session.seekResolve = finish;
    video.addEventListener("seeked", finish);
    if (!session.running) finish();
  });
}

function recordSegment(stream, mimeType, session) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let recorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType });
    } catch (error) {
      reject(new Error(`无法开始录制音频：${error.message}`));
      return;
    }
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) chunks.push(event.data);
    });
    recorder.addEventListener("error", () => reject(new Error("浏览器录制视频音频失败。")), { once: true });
    recorder.addEventListener("stop", () => {
      clearTimeout(session.segmentTimer);
      if (session.recorder === recorder) session.recorder = undefined;
      resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
    }, { once: true });
    session.recorder = recorder;
    recorder.start();
    session.segmentTimer = setTimeout(() => {
      if (recorder.state === "recording") recorder.stop();
    }, SEGMENT_DURATION_MS);
  });
}

async function drainQueue(session, settings) {
  if (session.processing) return;
  session.processing = true;
  try {
    while (session.running && session.queue.length) {
      const item = session.queue.shift();
      if (item.timelineEpoch !== session.timelineEpoch) continue;
      const translated = await sendForTranslation(settings, item.clip);
      if (translated && session.running && item.timelineEpoch === session.timelineEpoch) {
        showOverlay(translated);
      }
    }
  } catch (error) {
    endSession(session);
    showOverlay(`本地处理失败：${error.message}`, true);
  } finally {
    session.processing = false;
  }
}

async function runCapture(settings, session) {
  const video = findVideo();
  if (!video) {
    showOverlay("当前页面没有可播放的视频。", true);
    endSession(session);
    return;
  }

  const mimeType = chooseMimeType();
  if (!mimeType) {
    showOverlay("此浏览器不支持所需的音频录制格式。", true);
    endSession(session);
    return;
  }

  let capture;
  try {
    capture = captureAudio(video);
    showOverlay("正在加载本地模型，加载完成后开始识别…");
    await prepareModels();
    if (!session.running) return;
    session.onSeeking = () => {
      session.timelineEpoch += 1;
      session.queue.length = 0;
      session.seeking = true;
      if (subtitleText) subtitleText.textContent = "";
      if (session.recorder?.state === "recording") session.recorder.stop();
    };
    session.onSeeked = () => {
      session.seeking = false;
      session.seekResolve?.();
    };
    video.addEventListener("seeking", session.onSeeking);
    video.addEventListener("seeked", session.onSeeked);
    showOverlay("正在监听语音，模型仅在本地运行…");
    while (session.running && !video.ended) {
      await waitForSeeked(video, session);
      if (!session.running || video.ended) break;
      const timelineEpoch = session.timelineEpoch;
      const clip = await recordSegment(capture.stream, mimeType, session);
      if (!session.running) break;
      if (timelineEpoch !== session.timelineEpoch || session.seeking || video.seeking) continue;
      if (!clip.size) continue;
      if (session.queue.length >= 4) {
        session.queue.shift();
        showOverlay("本地处理速度落后于视频播放，已跳过较早的一段音频。", true);
      }
      session.queue.push({ clip, timelineEpoch });
      void drainQueue(session, settings);
    }
  } catch (error) {
    if (session.running) showOverlay(`发生错误：${error.message}`, true);
    endSession(session);
  } finally {
    if (session.onSeeking) video.removeEventListener("seeking", session.onSeeking);
    if (session.onSeeked) video.removeEventListener("seeked", session.onSeeked);
    capture?.source.getTracks().forEach((track) => track.stop());
    capture?.stream.getTracks().forEach((track) => track.stop());
    endSession(session);
  }
}

api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "update-caption-style") {
    applyCaptionStyle(message.captionStyle);
    sendResponse({ ok: true, active: Boolean(activeSession) });
    return false;
  }

  if (message?.type === "engine-status") {
    if (activeSession) showOverlay(message.message, message.message.startsWith("错误："));
    return false;
  }

  if (message?.type === "start-subtitles") {
    if (activeSession) {
      sendResponse({ ok: true, message: "此标签页已在显示字幕。" });
      return false;
    }
    const session = { running: true, queue: [], processing: false, timelineEpoch: 0, seeking: false };
    applyCaptionStyle(message.captionStyle);
    activeSession = session;
    showOverlay("正在启动字幕…");
    runCapture(message.settings, session);
    sendResponse({ ok: true, message: "字幕已开始。" });
    return false;
  }

  if (message?.type === "stop-subtitles") {
    const session = activeSession;
    const wasRunning = Boolean(session);
    if (session) endSession(session);
    clearOverlay();
    sendResponse({ ok: true, message: wasRunning ? "字幕已停止。" : "字幕当前未运行。" });
    return false;
  }
  return false;
});
