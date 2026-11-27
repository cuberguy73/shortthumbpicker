# ShortThumbPicker

A Chrome extension that lets you pick **any frame** of your video as the thumbnail in YouTube Studio on desktop, the same way the YouTube mobile app does.

Studio's built-in "Select from video" only offers three auto-picked frames. ShortThumbPicker adds a filmstrip slider so you can scrub to the exact frame you want, step frame by frame, adjust brightness and contrast, and drop it straight into Studio's thumbnail slot at full resolution.

Works for **Shorts (9:16)** and **long-form (16:9)** videos.

<p align="center">
  <img src="docs/picker-short.png" alt="The picker open on a vertical Short: large preview, timestamp and frame readout, brightness and contrast sliders, and a filmstrip with the selected frame boxed" width="720">
</p>

<p align="center">
  <img src="docs/picker-longform.png" alt="The picker open on a 16:9 long-form video, with the filmstrip adapting to wide frames" width="720">
</p>

<p align="center"><sub>Mockups with placeholder footage. The picker shows your own video.</sub></p>

## Features

- **Filmstrip slider:** drag a selection box along a strip of frames, like the mobile picker.
- **Frame-accurate stepping:** ◀ / ▶ buttons or arrow keys move one frame. Shift + arrows (or the −1s / +1s buttons) jump a second.
- **Full-resolution frames:** grabbed from YouTube's highest-quality stream of your video (up to 4K, e.g. 2160×3840 for a 4K Short). Studio's own preview player streams at only 360p.
- **Brightness and contrast:** adjust with a live preview. The same adjustment is applied to the uploaded image.
- **You stay in control:** the frame goes into Studio's thumbnail slot, and nothing is saved until you click Studio's **Save** button.
- **No permissions, no servers:** the extension requests no Chrome permissions, collects no data and talks to nothing except YouTube's own pages.

## Install

ShortThumbPicker isn't on the Chrome Web Store, so you install it as an unpacked extension. It takes about a minute.

### 1. Get the files

**Option A: Download the ZIP**
1. On this page, click the green **Code** button, then **Download ZIP**.
2. Unzip it somewhere permanent, such as `Documents/Extensions/shortthumbpicker`. Chrome loads the extension from this folder, so don't delete or move it later.

**Option B: Clone with git**
```bash
git clone https://github.com/cuberguy73/shortthumbpicker.git
```

### 2. Load it into Chrome

1. Go to `chrome://extensions` in the address bar.
2. Turn on **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked**.
4. Select the `shortthumbpicker` folder, the one that contains `manifest.json`.
5. ShortThumbPicker appears in your extension list. Pin it if you like, although it has no toolbar popup.
6. **Reload** any YouTube Studio tabs you already had open.

It also works in other Chromium browsers (Edge, Brave, Arc, Vivaldi) through their own extensions page with developer mode on.

## How to use

1. In [YouTube Studio](https://studio.youtube.com), open a video's **Details** page.
2. Under **Thumbnail**, click **🎞 Pick any frame**.
3. Wait a few seconds while the video loads at full quality and the filmstrip builds.
4. Find your frame:
   - Drag or click along the filmstrip.
   - Use **← / →** for single frames and **Shift + ← / →** for one second.
   - **Home / End** jump to the first or last frame.
5. Optionally adjust **Brightness** and **Contrast**. **Reset** puts both back to 100%.
6. Click **Set as thumbnail** or press **Enter**.
7. Check the new thumbnail in Studio, then click **Save**. If you change your mind, click **Undo changes** instead.

The readout shows the timestamp, frame number and source resolution, so you know exactly what you're uploading.

## Requirements and limits

- **The video must be fully processed.** The picker loads it through YouTube's player, so a video that's still processing won't load yet.
- **Embedding must be allowed.** The picker uses YouTube's embedded player, so it won't work if you've turned off "Allow embedding" for the video. Tested with public and unlisted videos. Private videos may not load in the embedded player.
- **Frame quality matches YouTube's stream.** Frames come from YouTube's encoded version, so at lower resolutions they show some compression. For a perfectly clean frame, export a still from your edit instead.
- **Thumbnail limits still apply.** YouTube allows thumbnails up to 50MB from desktop, and ShortThumbPicker uploads a high-quality JPEG well under that. Studio's daily custom-thumbnail limit still applies too.

## How it works

| File | Role |
| --- | --- |
| `manifest.json` | Manifest V3 config. Two content scripts, no permissions. |
| `studio.js` | Runs on `studio.youtube.com`. Adds the button, draws the picker UI in a shadow DOM, and puts the final JPEG into Studio's thumbnail `<input type="file">`. |
| `embed-bridge.js` | Runs in the page context of a `youtube.com/embed/…` iframe that the picker opens. It's only active when the URL carries `ytfp=1` and the frame is embedded. It forces the highest playback quality, seeks with the player API, captures frames to a canvas, and sends them back with `postMessage`, checking the origin on both sides. |

Frames are captured from YouTube's own player because Studio's preview video is cross-origin (it can't be drawn to a canvas) and only 360p. The embed's video is same-origin inside its own frame, so it can be captured at full quality there.

## Troubleshooting

- **No "Pick any frame" button:** reload the Studio tab after installing or updating the extension. The button sits directly under the Thumbnail section.
- **"Couldn't load the video":** the video is probably still processing, or embedding is turned off for it (Details → Show more → License and distribution → Allow embedding).
- **Stuck on "Loading the video at full quality…":** close the picker, reload Studio and try again. Big 4K long-form videos can take a few extra seconds.
- **The thumbnail didn't change:** check whether Studio showed an error, such as the daily thumbnail limit. Custom thumbnails also require a verified channel.

If YouTube changes Studio's layout, the button or upload step may break. Please open an issue.

## Updating

- **ZIP install:** download the new ZIP, replace the folder contents, then click the ↻ reload icon on the extension's card in `chrome://extensions`.
- **git install:** run `git pull`, then click ↻ reload.

Reload Studio afterwards.

## Privacy

ShortThumbPicker has no background script, analytics or network requests of its own. Frames are processed in your browser and only go to YouTube, through Studio's normal thumbnail upload when you click Save.

## Licence

[MIT](LICENSE)

*Not affiliated with or endorsed by YouTube or Google.*
