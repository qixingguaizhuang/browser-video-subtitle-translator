"use strict";

const api = globalThis.browser ?? globalThis.chrome;
const fields = ["sourceLanguage", "targetLanguage"];
const defaults = { sourceLanguage: "auto", targetLanguage: "zho_Hans" };
const defaultCaptionStyle = { fontSize: 24, color: "#ffffff" };
const status = document.getElementById("status");
const fontSizeInput = document.getElementById("fontSize");
const fontSizeValue = document.getElementById("fontSizeValue");
const fontColorInput = document.getElementById("fontColor");

function storageGet(keys) {
  return new Promise((resolve, reject) => {
    api.storage.local.get(keys, (result) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(result);
    });
  });
}

function storageSet(values) {
  return new Promise((resolve, reject) => {
    api.storage.local.set(values, () => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve();
    });
  });
}

function queryTabs() {
  return new Promise((resolve, reject) => {
    api.tabs.query({}, (tabs) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(tabs);
    });
  });
}

function createTab(properties) {
  return new Promise((resolve, reject) => {
    api.tabs.create(properties, (tab) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(tab);
    });
  });
}

function waitForTab(tabId) {
  return new Promise((resolve, reject) => {
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      api.tabs.onUpdated.removeListener(onUpdated);
      if (error) reject(error);
      else resolve();
    };
    const onUpdated = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === "complete") finish();
    };

    api.tabs.onUpdated.addListener(onUpdated);
    api.tabs.get(tabId, (tab) => {
      const error = api.runtime.lastError;
      if (error) finish(new Error(error.message));
      else if (tab.status === "complete") finish();
    });
  });
}

async function ensureEngineTab() {
  const engineUrl = api.runtime.getURL("engine.html");
  const tabs = await queryTabs();
  if (tabs.some((tab) => tab.url === engineUrl)) return;
  const tab = await createTab({ url: engineUrl, active: false });
  await waitForTab(tab.id);
}

function queryActiveTab() {
  return new Promise((resolve, reject) => {
    api.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else if (!tabs[0]?.id) reject(new Error("未找到当前活动标签页。"));
      else resolve(tabs[0]);
    });
  });
}

function sendToTab(tabId, message) {
  return new Promise((resolve, reject) => {
    api.tabs.sendMessage(tabId, message, (response) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error("此页面无法使用扩展，请切换到普通网页后重试。"));
      else resolve(response);
    });
  });
}

function readSettings() {
  return Object.fromEntries(fields.map((id) => [id, document.getElementById(id).value]));
}

function readCaptionStyle() {
  return {
    fontSize: Number(fontSizeInput.value),
    color: fontColorInput.value
  };
}

function updateFontSizeValue() {
  fontSizeValue.value = `${fontSizeInput.value}px`;
  fontSizeValue.textContent = fontSizeValue.value;
}

async function saveAndApplyCaptionStyle() {
  const captionStyle = readCaptionStyle();
  await storageSet({ captionStyle });
  try {
    const tab = await queryActiveTab();
    const response = await sendToTab(tab.id, { type: "update-caption-style", captionStyle });
    status.textContent = response?.active
      ? "字幕外观已即时更新。"
      : "字幕外观已保存，下次启动字幕时生效。";
  } catch (error) {
    status.textContent = `字幕外观已保存。${error.message}`;
  }
}

fontSizeInput.addEventListener("input", updateFontSizeValue);
fontSizeInput.addEventListener("change", () => {
  saveAndApplyCaptionStyle().catch((error) => {
    status.textContent = `无法保存字幕外观：${error.message}`;
  });
});
fontColorInput.addEventListener("change", () => {
  saveAndApplyCaptionStyle().catch((error) => {
    status.textContent = `无法保存字幕外观：${error.message}`;
  });
});

document.getElementById("start").addEventListener("click", async () => {
  try {
    const settings = readSettings();
    const captionStyle = readCaptionStyle();
    await storageSet({ settings, captionStyle });
    status.textContent = "正在准备本地模型…";
    await ensureEngineTab();
    const tab = await queryActiveTab();
    const response = await sendToTab(tab.id, { type: "start-subtitles", settings, captionStyle });
    status.textContent = response?.ok ? response.message : (response?.error ?? "无法启动字幕。");
  } catch (error) {
    status.textContent = `操作失败：${error.message}`;
  }
});

document.getElementById("stop").addEventListener("click", async () => {
  try {
    const tab = await queryActiveTab();
    const response = await sendToTab(tab.id, { type: "stop-subtitles" });
    status.textContent = response?.ok ? "字幕已停止。" : (response?.error ?? "无法停止字幕。");
  } catch (error) {
    status.textContent = `操作失败：${error.message}`;
  }
});

storageGet(["settings", "captionStyle"])
  .then(({ settings, captionStyle }) => {
    const values = { ...defaults, ...settings };
    for (const id of fields) document.getElementById(id).value = values[id];
    const style = {
      ...defaultCaptionStyle,
      ...captionStyle
    };
    const fontSize = Number(style.fontSize);
    fontSizeInput.value = String(Number.isFinite(fontSize) ? Math.max(16, Math.min(48, fontSize)) : defaultCaptionStyle.fontSize);
    fontColorInput.value = /^#[0-9a-f]{6}$/i.test(style.color) ? style.color : defaultCaptionStyle.color;
    updateFontSizeValue();
  })
  .catch((error) => {
    status.textContent = `无法读取设置：${error.message}`;
  });
