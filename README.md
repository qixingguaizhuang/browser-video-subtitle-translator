# Browser Video Subtitle Translator

A Chrome/Edge and Firefox extension prototype that captures audio from a playing HTML video, recognizes speech locally, translates it locally, and displays translated subtitles over the video.

## How it works

- Speech recognition uses the multilingual `Xenova/whisper-tiny` model.
- Translation uses `Xenova/nllb-200-distilled-600M`.
- Audio is processed inside a local extension page; no audio, transcript, or API key is sent to a translation service.
- Model files are downloaded from Hugging Face on first use and cached by the browser. The first download is several hundred MB; after caching, inference can run without a network connection.
- A compatible GPU is used when available; the extension falls back to CPU/WASM. Speed and memory use depend on the device.
- Captions are produced in 8-second audio batches and may lag behind the video. This prototype does not provide word-level synchronization.

## Install for development

1. Install Node.js 20.19 or later.
2. Run `npm install` and `npm run build`.
3. In Chrome or Edge, open `chrome://extensions` or `edge://extensions`, enable Developer mode, and choose **Load unpacked**. Select `dist/chromium`.
4. In Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `dist/firefox/manifest.json`.
5. Play a video, open the extension popup, select spoken and target languages, then choose **Start offline subtitles**. The first run downloads the models.

## Supported languages

The UI includes common languages supported by NLLB. Spoken-language auto-detection is provided by Whisper; if detection fails, select the spoken language manually.

## Limitations and privacy

The extension needs site access so it can find video elements on arbitrary pages. Audio capture starts only after the user clicks **Start offline subtitles**. DRM-protected media, cross-origin players that block audio capture, inaccessible frames, and pages without an HTML `<video>` element may not work. Model files must be downloaded once; browser cache eviction may require downloading them again.

Run the unit tests with `npm test`.
