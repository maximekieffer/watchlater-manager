"use strict";
/*
 * Watch Later Manager: EVERYTHING that depends on YouTube's page structure lives here.
 *
 * When YouTube changes its page, this should be the only file to edit.
 *  - SEL  : CSS selectors. Each entry is a LIST tried in order; the first one that
 *           matches wins. Put a new variant FIRST and keep the old ones as fallbacks.
 *  - DATA : where to read the internal data (.data) of YouTube's components.
 *           This is the primary source (more stable than the HTML); HTML is the fallback.
 *  - TEXT : multilingual text hints (dates, labels).
 *
 * The popup's "Diagnostic" button tests each entry and exports the page structure
 * (no personal content) to make fixes easy.
 */

var WLM = {};

WLM.SEL = {
  // ---------- Playlist page (youtube.com/playlist?list=WL) ----------
  activeBrowse: ['ytd-browse[page-subtype="playlist"]:not([hidden])'],
  // The panel goes right BEFORE the video list (right-hand column)…
  panelBefore: ["ytd-playlist-video-list-renderer"],
  // …otherwise at the top of this container (can be covered by the header card, seen 2026-12-16).
  panelAnchor: ["ytd-two-column-browse-results-renderer #primary", "#primary"],
  playlistTitle: [
    "yt-page-header-view-model h1",
    "ytd-playlist-header-renderer yt-dynamic-sizing-formatted-string",
    "ytd-playlist-header-renderer #title",
  ],
  // Playlist header, to read the advertised video count ("20 videos").
  playlistHeader: ["ytd-playlist-header-renderer"],
  playlistStats: ["ytd-playlist-header-renderer .metadata-stats", "ytd-playlist-byline-renderer", "ytd-playlist-header-renderer"],
  item: ["ytd-playlist-video-renderer"],
  // The following entries are searched INSIDE an item.
  itemLink: ["a#video-title", "a#thumbnail"],
  itemTitle: ["#video-title"],
  itemChannel: ["ytd-channel-name a", "#channel-name a", "#byline a"],
  itemInfoSpans: ["#video-info span", "#metadata-line span"],
  itemProgress: [
    ".ytwThumbnailOverlayResumePlaybackRendererThumbnailOverlayResumePlaybackProgress", // seen 2026-12-16
    'ytw-thumbnail-overlay-resume-playback-renderer [style*="width"]',
    "ytd-thumbnail-overlay-resume-playback-renderer #progress",
    ".ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment",
    'yt-thumbnail-overlay-progress-bar-view-model [style*="width"]',
  ],
  itemMenuButton: [
    "#menu yt-icon-button#button button",
    "#menu button#button",
    "#menu button[aria-label]",
    "ytd-menu-renderer button",
  ],
  continuation: ["ytd-continuation-item-renderer"],
  // Entries of the open ⋮ menu (inside YouTube's popup container).
  popupMenuItem: [
    "ytd-popup-container ytd-menu-service-item-renderer",
    "ytd-popup-container ytd-menu-navigation-item-renderer",
    "ytd-popup-container yt-list-item-view-model",
    "ytd-popup-container tp-yt-paper-item",
  ],
  menuItemClickable: ["tp-yt-paper-item", '[role="menuitem"]', "button", '[role="button"]'],

  // ---------- Video page (youtube.com/watch) ----------
  actionsRoot: ["ytd-watch-metadata #actions", "ytd-watch-flexy #actions"],
  // Searched INSIDE actionsRoot:
  actionRow: ["#top-level-buttons-computed", "#flexible-item-buttons"],
  overflowButton: [
    "ytd-menu-renderer > yt-button-shape#button-shape button",
    "ytd-menu-renderer > yt-icon-button#button button",
    "ytd-menu-renderer > yt-icon-button button",
  ],
  // "Save to…" dialog:
  saveOption: [
    "ytd-popup-container ytd-playlist-add-to-option-renderer",
    "ytd-popup-container toggleable-list-item-view-model", // seen 2026-12-16
    "ytd-popup-container yt-list-item-view-model",
  ],
  // Searched INSIDE an option:
  saveOptionToggle: ["tp-yt-paper-checkbox", '[role="checkbox"]', "[aria-pressed]", "button", '[role="button"]'],
  // The new Save sheet has no close button (Escape closes it).
  saveDialogClose: [
    "ytd-add-to-playlist-renderer #close-button button",
    "ytd-add-to-playlist-renderer #close-button",
    "yt-panel-header-view-model button",
  ],
  openPopups: [
    "ytd-popup-container tp-yt-paper-dialog",
    "ytd-popup-container tp-yt-iron-dropdown",
    "ytd-popup-container yt-sheet-view-model",
  ],
  backdrop: ["tp-yt-iron-overlay-backdrop"],
};

/* ---------- Internal component data (.data) ---------- */

// Reads a YouTube component's .data object (page side, via Firefox's wrappedJSObject).
WLM.raw = (el) => {
  try {
    const w = el && (el.wrappedJSObject || el);
    return (w && (w.data || w.__data?.data)) || null;
  } catch (_) {
    return null;
  }
};

// Text of a YouTube object: { simpleText } or { runs: [{ text }] } or { content }.
WLM.ytText = (o) => {
  try {
    if (!o) return "";
    if (typeof o === "string") return o;
    if (o.simpleText != null) return String(o.simpleText);
    if (o.content != null) return String(o.content);
    if (o.runs) {
      let s = "";
      for (let i = 0; i < o.runs.length; i++) s += String(o.runs[i]?.text ?? "");
      return s;
    }
  } catch (_) {}
  return "";
};

WLM.DATA = {
  // Playlist item (playlistVideoRenderer). Returns null if .data is unreadable.
  item(el) {
    const d = WLM.raw(el);
    if (!d || !d.videoId) return null;
    try {
      let progress = null;
      const ov = d.thumbnailOverlays;
      if (ov) {
        for (let i = 0; i < ov.length; i++) {
          const r = ov[i] && ov[i].thumbnailOverlayResumePlaybackRenderer;
          if (r && r.percentDurationWatched != null) progress = Number(r.percentDurationWatched);
        }
      }
      const info = [];
      if (d.videoInfo) {
        if (d.videoInfo.runs) {
          for (let i = 0; i < d.videoInfo.runs.length; i++) info.push(String(d.videoInfo.runs[i]?.text ?? ""));
        } else info.push(WLM.ytText(d.videoInfo));
      }
      if (d.publishedTimeText) info.push(WLM.ytText(d.publishedTimeText));
      return {
        id: String(d.videoId),
        setVideoId: d.setVideoId ? String(d.setVideoId) : null, // id of the entry inside the playlist
        title: WLM.ytText(d.title).trim(),
        channel: WLM.ytText(d.shortBylineText).trim(),
        progress,
        info,
        // Private/deleted videos (seen 2026-12-16): no isPlayable field, no channel, no duration.
        playable:
          d.isPlayable === false || (d.isPlayable == null && !d.shortBylineText && !d.lengthSeconds) ? false : true,
      };
    } catch (_) {
      return null;
    }
  },

  // ⋮ menu entry: is it "Remove from this playlist"? For which video?
  // Returns { remove, videoId, setVideoId, playlistId } or null if .data is unreadable.
  // On Watch Later, YouTube uses ACTION_REMOVE_VIDEO + setVideoId (seen 2026-12-16).
  menuRemove(el) {
    const d = WLM.raw(el);
    if (!d) return null;
    const none = { remove: false, videoId: null, setVideoId: null, playlistId: null };
    try {
      const pe = d.serviceEndpoint && d.serviceEndpoint.playlistEditEndpoint;
      if (!pe || !pe.actions) return none;
      for (let i = 0; i < pe.actions.length; i++) {
        const a = pe.actions[i];
        const act = a ? String(a.action) : "";
        if (act === "ACTION_REMOVE_VIDEO" || act === "ACTION_REMOVE_VIDEO_BY_VIDEO_ID") {
          return {
            remove: true,
            videoId: a.removedVideoId ? String(a.removedVideoId) : null,
            setVideoId: a.setVideoId ? String(a.setVideoId) : null,
            playlistId: pe.playlistId ? String(pe.playlistId) : null,
          };
        }
      }
      return none;
    } catch (_) {
      return null;
    }
  },

  // Save dialog option: { playlistId, title, checked } or null.
  saveOption(el) {
    const d = WLM.raw(el);
    if (!d) return null;
    // New sheet (toggleable-list-item-view-model, seen 2026-12-16): no playlistId,
    // title in defaultListItem; the real state is read from aria-pressed (isToggled is only the initial state).
    if (!d.playlistId) {
      try {
        const title = WLM.ytText(d.defaultListItem && d.defaultListItem.listItemViewModel && d.defaultListItem.listItemViewModel.title);
        return title ? { playlistId: null, title, checked: null } : null;
      } catch (_) {
        return null;
      }
    }
    try {
      const c = d.containsSelectedVideos;
      return { playlistId: String(d.playlistId), checked: c === "ALL" ? true : c === "NONE" ? false : null };
    } catch (_) {
      return null;
    }
  },
};

/* ---------- Text hints (all languages, lowercase) ---------- */

WLM.TEXT = {
  // Start of the Save button's label (aria-label or text).
  saveLabels: ["enregistrer", "save", "speichern", "guardar", "salva", "salvar", "opslaan", "zapisz"],
  // Name of the "Watch later" playlist.
  watchLaterNames: [
    "à regarder plus tard",
    "watch later",
    "später ansehen",
    "ver más tarde",
    "guarda più tardi",
    "assistir mais tarde",
    "ver mais tarde",
    "later bekijken",
    "do obejrzenia",
  ],
  // Words signalling a "date added" (rather than upload date).
  addedWords: ["ajouté", "ajoutée", "added", "hinzugefügt", "añadido", "agregado", "aggiunto", "adicionado"],
  // A text is read as a date only if it contains one of these markers
  // (otherwise "1,3 M" views would be read as "3 m" = 3 months).
  ageMarkers: ["il y a", "ago", "vor ", "hace", " fa", "há", "geleden", "temu"],
  // Relative units, whole word (abbreviations included): [regex, number of days].
  // YouTube FR abbreviates (seen 2026-12-16): "il y a 1 a", "il y a 3 m.", "il y a 12 h".
  ageUnits: [
    [/^(s|sec|secs|secondes?|seconds?|sekunden?|segundos?|secondi)$/, 1 / 86400],
    [/^(min|mins|minutes?|minuten?|minutos?|minuti)$/, 1 / 1440],
    [/^(h|hr|hrs|heures?|hours?|std|stunden?|horas?|ore|ora)$/, 1 / 24],
    [/^(j|d|jours?|days?|tag|tagen?|tage|días?|dias?|giorni|giorno)$/, 1],
    [/^(sem|w|wk|wks|semaines?|weeks?|wochen?|semanas?|settimane?|settimana)$/, 7],
    [/^(m|mo|mos|mois|months?|monat|monaten?|mes|meses|mês|mesi|mese)$/, 30],
    [/^(a|an|ans|années?|annees?|y|yr|yrs|years?|jahr|jahren?|años?|anos?|anni|anno)$/, 365],
  ],
};

// "il y a 3 m.", "il y a 1 a", "3 months ago", "vor 3 Monaten"… → number of days, or null.
WLM.parseAge = (text) => {
  const t = WLM.norm(text);
  if (!WLM.TEXT.ageMarkers.some((m) => t.includes(m))) return null;
  const re = /(\d+)\s*(\p{L}+)/gu;
  let m;
  while ((m = re.exec(t))) {
    const n = Number(m[1]);
    for (const [rx, days] of WLM.TEXT.ageUnits) if (rx.test(m[2])) return n * days;
  }
  return null;
};

WLM.isAddedText = (text) => {
  const t = WLM.norm(text);
  return WLM.TEXT.addedWords.some((w) => t.includes(w));
};

WLM.norm = (s) =>
  String(s || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
