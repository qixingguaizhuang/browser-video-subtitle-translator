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
    if (error) showOverlay(`Could not save subtitle style: ${error.message}`, true);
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
    dragHandle.textContent = "Move";
    dragHandle.title = "Drag to move subtitles";
    dragHandle.setAttribute("aria-label", "Drag to move subtitles");
    const decreaseButton = document.createElement("button");
    decreaseButton.type = "button";
    decreaseButton.textContent = "A-";
    decreaseButton.title = "Decrease subtitle font size";
    decreaseButton.setAttribute("aria-label", "Decrease subtitle font size");
    subtitleSizeLabel = document.createElement("span");
    subtitleSizeLabel.className = "size-label";
    const increaseButton = document.createElement("button");
    increaseButton.type = "button";
    increaseButton.textContent = "A+";
    increaseButton.title = "Increase subtitle font size";
    increaseButton.setAttribute("aria-label", "Increase subtitle font size");
    subtitleColorInput = document.createElement("input");
    subtitleColorInput.type = "color";
    subtitleColorInput.className = "color-input";
    subtitleColorInput.title = "Subtitle font color";
    subtitleColorInput.setAttribute("aria-label", "Subtitle font color");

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
    reader.onerror = () => reject(new Error("Could not read the recorded audio."));
    reader.onload = () => {
      const audio = String(reader.result).split(",", 2)[1];
      api.runtime.sendMessage(
        { type: "local-transcribe-and-translate", settings, audio },
        (response) => {
          const error = api.runtime.lastError;
          if (error) reject(new Error(error.message));
          else if (!response?.ok) reject(new Error(response?.error ?? "Local transcription failed."));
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
      else if (!response?.ok) reject(new Error(response?.error ?? "Could not load the local models."));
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
  if (!capture) throw new Error("This browser does not support capturing audio from this video.");
  const source = capture.call(video);
  const tracks = source.getAudioTracks();
  if (!tracks.length) {
    source.getTracks().forEach((track) => track.stop());
    throw new Error("No audio track is available. The player may block capture or the video may be muted.");
  }
  return { stream: new MediaStream(tracks), source };
}

function endSession(session) {
  session.running = false;
  clearTimeout(session.segmentTimer);
  if (session.recorder?.state === "recording") session.recorder.stop();
  session.queue.length = 0;
  if (activeSession === session) activeSession = undefined;
}

function recordSegment(stream, mimeType, session) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let recorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType });
    } catch (error) {
      reject(new Error(`Could not start audio recording: ${error.message}`));
      return;
    }
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) chunks.push(event.data);
    });
    recorder.addEventListener("error", () => reject(new Error("The browser failed while recording video audio.")), { once: true });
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
      const clip = session.queue.shift();
      const translated = await sendForTranslation(settings, clip);
      if (translated && session.running) showOverlay(translated);
    }
  } catch (error) {
    endSession(session);
    showOverlay(error.message, true);
  } finally {
    session.processing = false;
  }
}

async function runCapture(settings, session) {
  const video = findVideo();
  if (!video) {
    showOverlay("No playable video element was found on this page.", true);
    endSession(session);
    return;
  }

  const mimeType = chooseMimeType();
  if (!mimeType) {
    showOverlay("This browser has no supported audio recording format.", true);
    endSession(session);
    return;
  }

  let capture;
  try {
    capture = captureAudio(video);
    showOverlay("Loading local models before listening…");
    await prepareModels();
    if (!session.running) return;
    showOverlay("Listening for speech. Models run locally…");
    while (session.running && !video.ended) {
      const clip = await recordSegment(capture.stream, mimeType, session);
      if (!session.running) break;
      if (!clip.size) continue;
      if (session.queue.length >= 4) {
        session.queue.shift();
        showOverlay("Local processing is behind playback; an older audio segment was skipped.", true);
      }
      session.queue.push(clip);
      void drainQueue(session, settings);
    }
  } catch (error) {
    if (session.running) showOverlay(error.message, true);
    endSession(session);
  } finally {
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
    if (activeSession) showOverlay(message.message, message.message.startsWith("Error:"));
    return false;
  }

  if (message?.type === "start-subtitles") {
    if (activeSession) {
      sendResponse({ ok: true, message: "Subtitles are already running on this tab." });
      return false;
    }
    const session = { running: true, queue: [], processing: false };
    applyCaptionStyle(message.captionStyle);
    activeSession = session;
    showOverlay("Starting subtitles…");
    runCapture(message.settings, session);
    sendResponse({ ok: true, message: "Subtitle capture started." });
    return false;
  }

  if (message?.type === "stop-subtitles") {
    const session = activeSession;
    const wasRunning = Boolean(session);
    if (session) endSession(session);
    clearOverlay();
    sendResponse({ ok: true, message: wasRunning ? "Subtitles stopped." : "Subtitles were not running." });
    return false;
  }
  return false;
});
