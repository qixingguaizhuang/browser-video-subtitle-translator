# 浏览器视频字幕翻译

适用于 Chrome、Edge 和 Firefox 的浏览器扩展，可在本地识别网页视频语音、翻译并显示字幕。

## 下载

- [Chrome / Edge 插件](https://github.com/qixingguaizhuang/browser-video-subtitle-translator/releases/latest/download/browser-video-subtitle-translator-chromium.zip)
- [Firefox 插件](https://github.com/qixingguaizhuang/browser-video-subtitle-translator/releases/latest/download/browser-video-subtitle-translator-firefox.zip)

下载并解压后：

- **Chrome / Edge**：打开 `chrome://extensions` 或 `edge://extensions`，开启“开发者模式”，选择“加载已解压的扩展程序”，并选中解压后的 `chromium` 文件夹。
- **Firefox**：打开 `about:debugging#/runtime/this-firefox`，选择“临时载入附加组件”，并选中 `firefox/manifest.json`。

## 使用方法

1. 打开带有 HTML 视频的网页并播放视频。
2. 点击扩展图标，选择语音语言和目标语言。
3. 在“字幕外观”中调整字号和字体颜色；设置会自动保存并即时应用。
4. 点击“开始离线字幕”。首次使用时会下载语音识别和翻译模型（数百 MB）。
5. 使用视频上的“拖动”手柄移动字幕条，也可用 `A-`、`A+` 和颜色控件快速调整外观。拖动视频进度条后，扩展会丢弃跳转前的音频和结果，从新位置继续识别。

## 工作方式

- 语音识别使用多语言 `Xenova/whisper-tiny` 模型。
- 翻译使用 `Xenova/nllb-200-distilled-600M` 模型。
- 音频、转写文本和 API 密钥不会发送到翻译服务；处理过程在本地完成。
- 首次使用时从 Hugging Face 下载模型，并缓存在浏览器中。缓存后可在无网络时推理。
- 设备支持时优先使用 GPU，否则回退到 CPU/WASM。速度和内存占用取决于设备性能。
- 字幕以 6 秒音频片段生成。模型会在开始录音前加载以减少初始积压；设备较慢时仍可能落后于视频并跳过较早的片段。

## 支持的语言

界面提供 NLLB 支持的常用语言。语音语言可由 Whisper 自动检测；如果检测失败，可在扩展弹窗中手动选择。

## 限制与隐私

扩展需要访问网站，以便读取网页中的视频元素。只有用户点击“开始离线字幕”后才会捕获音频。受 DRM 保护的视频、禁止音频捕获的跨域播放器、无法访问的内嵌框架，以及没有 HTML `<video>` 元素的页面可能无法使用。模型文件首次需要下载；如果浏览器清理了缓存，可能需要重新下载。

## 开发与测试

需要 Node.js 20.19 或更高版本。运行 `npm install` 和 `npm run build`，再按上述方式加载 `dist/chromium` 或 `dist/firefox/manifest.json`。运行 `npm test` 执行单元测试。
