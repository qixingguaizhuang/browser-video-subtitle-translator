"use strict";

const api = globalThis.browser ?? globalThis.chrome;
const SEGMENT_DURATION_MS = 6000;
let activeSession;
let subtitleHost;
let subtitleText;
let statusText;
let hideTimer;

function showOverlay(message, isError = false) {
  if (!document.documentElement) return;
  if (!subtitleHost) {
    subtitleHost = document.createElement("div");
    subtitleHost.style.cssText = "all:initial;position:fixed;z-index:2147483647;left:50%;bottom:12%;transform:translateX(-50%);pointer-events:none;";
    const shadow = subtitleHost.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      .caption { max-width:min(82vw,1000px); padding:10px 18px; border-radius:8px;
        color:#fff; background:rgba(0,0,0,.82); font:600 24px/1.4 system-ui,sans-serif;
        text-align:center; text-shadow:0 1px 2px #000; overflow-wrap:anywhere; }
      .error { background:rgba(130,20,20,.92); font-size:16px; }
    `;
    subtitleText = document.createElement("div");
    subtitleText.className = "caption";
    statusText = document.createElement("div");
    statusText.className = "caption";
    statusText.style.display = "none";
    shadow.append(style, subtitleText, statusText);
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
