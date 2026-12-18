"use strict";

const api = globalThis.browser ?? globalThis.chrome;
let running = false;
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
  running = false;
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
      const mimeType = blob.type || "audio/webm";
      const extension = mimeType.includes("ogg") ? "ogg" : "webm";
      api.runtime.sendMessage(
        { type: "transcribe-and-translate", settings, audio, mimeType, extension },
        (response) => {
          const error = api.runtime.lastError;
          if (error) reject(new Error(error.message));
          else if (!response?.ok) reject(new Error(response?.error ?? "Transcription failed."));
          else resolve(response.result.text);
        }
      );
    };
    reader.readAsDataURL(blob);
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

function recordSegment(stream, mimeType) {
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
    recorder.addEventListener("stop", () => resolve(new Blob(chunks, { type: recorder.mimeType || mimeType })), { once: true });
    recorder.start();
    setTimeout(() => {
      if (recorder.state === "recording") recorder.stop();
    }, 6000);
  });
}

async function runCapture(settings) {
  const video = findVideo();
  if (!video) {
    showOverlay("No playable video element was found on this page.", true);
    running = false;
    return;
  }

  let capture;
  try {
    capture = captureAudio(video);
  } catch (error) {
    showOverlay(error.message, true);
    running = false;
    return;
  }

  const mimeType = chooseMimeType();
  if (!mimeType) {
    capture.source.getTracks().forEach((track) => track.stop());
    showOverlay("This browser has no supported audio recording format.", true);
    running = false;
    return;
  }

  showOverlay("Listening for speech…");
  try {
    while (running) {
      const clip = await recordSegment(capture.stream, mimeType);
      if (!running) break;
      if (!clip.size) continue;
      const translated = await sendForTranslation(settings, clip);
      if (translated && running) showOverlay(translated);
    }
  } catch (error) {
    showOverlay(error.message, true);
    running = false;
  } finally {
    capture.source.getTracks().forEach((track) => track.stop());
    capture.stream.getTracks().forEach((track) => track.stop());
  }
}

api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "start-subtitles") {
    if (running) {
      sendResponse({ ok: true, message: "Subtitles are already running on this tab." });
      return false;
    }
    running = true;
    showOverlay("Starting subtitles…");
    runCapture(message.settings);
    sendResponse({ ok: true, message: "Subtitle capture started." });
    return false;
  }

  if (message?.type === "stop-subtitles") {
    const wasRunning = running;
    clearOverlay();
    sendResponse({ ok: true, message: wasRunning ? "Subtitles stopped." : "Subtitles were not running." });
    return false;
  }
  return false;
});
