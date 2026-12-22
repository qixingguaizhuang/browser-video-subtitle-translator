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

## 桌面版（Windows / macOS）

桌面版内置 Chromium 浏览器，可直接输入视频网页地址；支持拖动字幕、调整字号和颜色，并支持本地模型或第三方翻译 API：

- **本地模型**：Whisper 本地识别，NLLB 本地翻译。模型不嵌入安装包，用户从模型页面单独下载后，在应用中选择模型目录。
- **第三方 API**：语音仍由本地 Whisper 识别，只将识别出的文字发送到用户配置的 OpenAI 兼容 `/chat/completions` 服务。API 地址和模型名称可自定义；密钥通过系统安全存储加密保存。此模式也需要单独下载 Whisper 模型。

### 打开桌面版

目前仓库提供桌面版源码，尚未提供可直接下载的 Windows 或 macOS 安装包。要从源码启动：

1. 安装 Node.js 22.12 或更高版本。
2. 克隆仓库，并在仓库根目录打开终端。
3. 安装依赖并启动应用：

```bash
npm install
npm run start:desktop
```

应用启动后，在顶部输入视频网页地址并打开。开始翻译前先准备模型，并在应用设置区域点击“选择目录”；第三方 API 翻译模式也需要 Whisper 模型。

### 单独下载和选择模型

模型下载页面：

- [Whisper Tiny（q8）](https://huggingface.co/Xenova/whisper-tiny/tree/main)
- [NLLB 200 distilled 600M（q8）](https://huggingface.co/Xenova/nllb-200-distilled-600M/tree/main)

在每个模型页面下载对应的 q8 ONNX 权重、配置、分词器及处理器文件，并保留模型仓库提供的目录结构。将模型按下方结构保存，然后在应用中选择最外层的“模型目录”：

```text
模型目录/
└── Xenova/
    ├── whisper-tiny/
    │   ├── config.json
    │   ├── tokenizer.json
    │   └── onnx/...
    └── nllb-200-distilled-600M/
        ├── config.json
        ├── tokenizer.json
        └── onnx/...
```

应用里的“选择目录”用于指定该模型根目录；“打开目录”和模型下载按钮可帮助管理文件。模型权重不提交到 Git，也不包含在安装包中。请确保所选模型已包含该任务所需的全部文件，否则开始翻译时会提示模型文件缺失。

### 打包安装程序

模型不随安装程序打包，安装应用后仍需按上述说明单独下载模型。构建命令：

```bash
# Windows 安装程序（NSIS）
npm run package:desktop:win

# macOS 磁盘映像（DMG）
npm run package:desktop:mac
```

Windows 安装程序应在 Windows 上构建（Linux 上构建 NSIS 还需要 Wine）；macOS DMG 必须在 macOS 上构建。正式发布前还需配置对应平台的代码签名与公证。Electron 外壳不会自动提升推理速度；设备支持时应用会优先尝试 GPU，实际速度取决于硬件。受 DRM 保护或不允许捕获音频的视频可能无法识别。

## 开发与测试

扩展构建需要 Node.js 20.19 或更高版本；桌面版需要 Node.js 22.12 或更高版本。运行 `npm install` 和 `npm run build`，再按上述方式加载 `dist/chromium` 或 `dist/firefox/manifest.json`。运行 `npm test` 执行单元测试。
