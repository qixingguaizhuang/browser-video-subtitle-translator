# Browser Video Subtitle Translator

A small Chrome/Edge and Firefox extension prototype that listens to the audio of a playing HTML video, transcribes short audio clips through an OpenAI-compatible API, translates the transcript, and displays the result as an overlay.

## What it can and cannot do

- Works on pages where the extension can access an HTML `<video>` element and the browser exposes its audio stream.
- Needs an OpenAI-compatible API that supports `POST /audio/transcriptions` and `POST /chat/completions`.
- Does not guarantee support for DRM-protected media, cross-origin players that block audio capture, or sites that render video in inaccessible frames.
- Captions arrive in short batches and may lag behind the video. This prototype does not provide word-level synchronization.
- Audio clips and transcript text are sent to the API endpoint you configure. The extension does not save audio clips locally.

## Install for development

1. Clone this repository.
2. In Chrome or Edge, open `chrome://extensions` or `edge://extensions`, enable Developer mode, and choose **Load unpacked**. Select the repository folder.
3. In Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `manifest.firefox.json`.
4. Open the extension popup, enter your API endpoint, key, and model names, then save.
5. Play a video, open the popup, and choose **Start subtitles**.

The default endpoint is `https://api.openai.com/v1`. Any custom endpoint must be HTTPS, except localhost development servers.

## Privacy and permissions

The extension requests access to all sites so its user-activated content script can find video elements on arbitrary pages. It captures audio only after **Start subtitles** is clicked. Your API key is stored in the browser's extension storage and sent only to the API endpoint you configure. Review that provider's data-retention policy before use.

## Current defaults

- Transcription model: `gpt-4o-mini-transcribe`
- Translation model: `gpt-4o-mini`
- Target language: Chinese

These are editable in the popup. Model and endpoint compatibility depends on your API provider.
