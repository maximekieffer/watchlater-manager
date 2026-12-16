# Watch Later Manager

A Firefox extension that bulk-cleans your YouTube **Watch Later** list and brings back a one-click **Watch later** button under videos.

> Personal project, not affiliated with YouTube or Google. It works by clicking through YouTube's own interface, the way you would by hand.

## Features

**Cleaner panel** on `youtube.com/playlist?list=WL`
- Four modes: remove **everything**, **watched only** (progress ≥ a threshold, 90 % by default), **older than N days**, or **unavailable only** (deleted or private videos).
- Live preview ("12 of 48 videos will be removed"), a confirmation prompt that can't be skipped, a **Stop** button that works at any time, and a summary at the end.
- Optional **CSV export** of the list (title, channel, link, progress, age) before you clean.
- Paced removals (about 1.5 to 2.5 s apart, slightly randomised; adjustable).

**Watch later button** on video pages
- A round clock button right after **Save**. One click adds the video to Watch Later; a check mark shows it's saved; clicking again removes it.
- Detects the current state when a video opens, and follows YouTube's in-page navigation between videos.

**Toolbar popup**
- Shows where you are, links to Watch Later, summarises the last cleanup, holds the settings, and runs the **diagnostic**.

The interface is in English by default and in French when Firefox is set to French.

## Install

The extension isn't on addons.mozilla.org. Load it from source:

1. Download or clone this repository.
2. In Firefox, open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `extension/manifest.json`.
4. Reload any open YouTube tab.

A temporary add-on is removed when Firefox closes; repeat step 3 to load it again. If nothing shows up, check `about:addons` → Watch Later Manager → **Permissions** and allow access to `www.youtube.com`.

Requires Firefox 128 or later.

## Usage

1. Open your Watch Later list. The cleaner panel appears above the videos.
2. Pick a mode, then **Scan list**. The extension scrolls to load the whole list and counts what each mode would remove.
3. Optionally **Export list (CSV)**.
4. **Remove…**, then confirm. **Stop** halts the run; videos already removed stay removed.

YouTube hides unavailable videos by default. For "Unavailable only", first open the playlist's ⋮ menu → **Show unavailable videos**, then scan.

## Privacy and permissions

- **Host access** only to `https://www.youtube.com/watch*` and `https://www.youtube.com/playlist*`.
- **`storage`** for a few settings (mode, threshold, pacing) and the last cleanup summary, kept locally.
- **No network requests** of its own: no `fetch`, no `XMLHttpRequest`, no remote scripts, no analytics.
- The CSV export and the diagnostic file are generated locally and saved through your browser's download.

## When YouTube changes its page

YouTube updates its markup regularly, so selectors break from time to time. The extension stops with a clear message instead of clicking blindly.

1. On the page that misbehaves, click the extension icon → **Run diagnostic**.
2. A `wlm-diagnostic-….json` file is downloaded. It describes the page *structure* (tags, classes, aria attributes, data field names) and contains no titles, channel names or playlist names.
3. Update `extension/src/selectors.js`, the only file that knows about YouTube's structure:
   - `SEL`: CSS selectors. Each entry is a list tried in order; add the new variant **first** and keep the old ones.
   - `DATA`: where to read YouTube's internal component data, the primary source (the HTML is the fallback).
   - `TEXT`: multilingual labels and relative-date units.
4. In `about:debugging`, click **Reload**, then reload the YouTube tab.

## How it works

- **Reading**: video id, progress, age and availability are read first from the data YouTube attaches to its components (`element.wrappedJSObject.data`), then from the HTML if needed.
- **Removing**: ⋮ menu → "Remove from Watch later". The entry is identified by its internal action (`ACTION_REMOVE_VIDEO`), checked against the target video's playlist entry id, with the playlist name as a fallback. After each click the extension checks that the video is gone; otherwise it stops.
- **Saving**: the clock button opens YouTube's Save sheet invisibly, toggles the Watch Later entry and closes the sheet.

## Project structure

```
extension/
  manifest.json
  _locales/en/, _locales/fr/   UI strings
  src/
    selectors.js               all YouTube-specific selectors and data paths
    common.js                  shared helpers (DOM queries, waits, i18n)
    playlist.js                cleaner panel and removal logic
    watchpage.js               Watch later button
    diagnostic.js              structure export for troubleshooting
    content.css                styles injected into YouTube
  popup/                       toolbar popup
  icons/
diagnostics/                   drop diagnostic files here (git-ignored)
```

## Known limitations

- **Videos "blocked due to content"** look like normal videos in the list and can't be detected; remove them by hand.
- **Coming from the home page or search**: permissions only cover `/watch` and `/playlist`, so after an in-page navigation from elsewhere on YouTube the button appears only after a reload. Moving between videos works.
- **"Older than N days"** uses the upload date when YouTube doesn't show the date added; the panel says which one it uses.
- **"Watched"** is based on the progress bar, so a half-watched video isn't removed in that mode.
- **Firefox only** for now. Chrome and Edge need a page-world script to read YouTube's data, and PNG icons.

## Development

No build step: the `extension/` folder is loaded as is. To lint it with Mozilla's tool:

```sh
npx web-ext lint --source-dir extension
```

## How this was built

This extension was written with [Claude Code](https://claude.com/claude-code), Anthropic's AI coding assistant. The author wrote the specification, made the design decisions, and tested each step on real YouTube pages. Claude wrote the code and fixed selectors from the diagnostic files. Commits list Claude as co-author.

## License

[MIT](LICENSE)
