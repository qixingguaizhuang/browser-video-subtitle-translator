"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function loadHandler(fetch) {
  let handler;
  const chrome = {
    runtime: {
      onMessage: {
        addListener(listener) {
          handler = listener;
        }
      }
    }
  };
  const context = {
    URL,
    Blob,
    FormData,
    Uint8Array,
    atob,
    fetch,
    chrome,
    console
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "..", "background.js"), "utf8"),
    context
  );
  return handler;
}

function invoke(handler, message) {
  return new Promise((resolve) => {
    const shouldKeepChannelOpen = handler(message, {}, resolve);
    assert.equal(shouldKeepChannelOpen, true);
  });
}

test("rejects insecure non-local API endpoints before sending audio", async () => {
  let requestCount = 0;
  const handler = loadHandler(async () => {
    requestCount += 1;
    throw new Error("Unexpected network request");
  });
  const response = await invoke(handler, {
    type: "transcribe-and-translate",
    settings: { apiKey: "test-key", baseUrl: "http://example.com/v1" },
    audio: "YQ==",
    mimeType: "audio/webm",
    extension: "webm"
  });

  assert.equal(response.ok, false);
  assert.match(response.error, /must use HTTPS/);
  assert.equal(requestCount, 0);
});

test("transcribes and translates an audio clip through the configured endpoint", async () => {
  const requests = [];
  const handler = loadHandler(async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith("/audio/transcriptions")) {
      return { ok: true, json: async () => ({ text: "Hello there" }) };
    }
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: "你好" } }] })
    };
  });

  const response = await invoke(handler, {
    type: "transcribe-and-translate",
    settings: {
      apiKey: "test-key",
      baseUrl: "https://api.example.test/v1",
      transcriptionModel: "transcriber",
      translationModel: "translator",
      targetLanguage: "Chinese"
    },
    audio: "YQ==",
    mimeType: "audio/webm",
    extension: "webm"
  });

  assert.equal(response.ok, true);
  assert.equal(response.result.text, "你好");
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, "https://api.example.test/v1/audio/transcriptions");
  assert.equal(requests[1].url, "https://api.example.test/v1/chat/completions");
  assert.equal(requests[0].options.headers.Authorization, "Bearer test-key");
  const translation = JSON.parse(requests[1].options.body);
  assert.match(translation.messages[0].content, /Chinese/);
  assert.equal(translation.messages[1].content, "Hello there");
});
