"use strict";
/*
 * Watch Later Manager : TOUT ce qui dépend de la structure de YouTube est ici.
 *
 * Quand YouTube change sa page, c'est (normalement) le seul fichier à modifier.
 *  - SEL  : sélecteurs CSS. Chaque entrée est une LISTE essayée dans l'ordre ;
 *           la première qui trouve quelque chose gagne. Ajoutez la nouvelle
 *           variante EN TÊTE de liste, gardez les anciennes en secours.
 *  - DATA : où lire les données internes (.data) des composants YouTube.
 *           C'est la source prioritaire (plus stable que le HTML) ; le HTML
 *           sert de secours.
 *  - TEXT : indices de texte multilingues (dates, libellés).
 *
 * Le bouton « Diagnostic » du popup teste chacune de ces entrées et exporte la
 * structure de la page (sans contenu personnel) pour faciliter la correction.
 */

var WLM = {};

WLM.SEL = {
  // ---------- Page playlist (youtube.com/playlist?list=WL) ----------
  activeBrowse: ['ytd-browse[page-subtype="playlist"]:not([hidden])'],
  // Le panneau est inséré juste AVANT la liste des vidéos (colonne de droite)…
  panelBefore: ["ytd-playlist-video-list-renderer"],
  // …sinon en tête de ce conteneur (peut être recouvert par la carte d'en-tête, vu le 2026-12-16).
  panelAnchor: ["ytd-two-column-browse-results-renderer #primary", "#primary"],
  playlistTitle: [
    "yt-page-header-view-model h1",
    "ytd-playlist-header-renderer yt-dynamic-sizing-formatted-string",
    "ytd-playlist-header-renderer #title",
  ],
  // En-tête de la playlist, pour lire le nombre de vidéos annoncé (« 20 vidéos »).
  playlistHeader: ["ytd-playlist-header-renderer"],
  playlistStats: ["ytd-playlist-header-renderer .metadata-stats", "ytd-playlist-byline-renderer", "ytd-playlist-header-renderer"],
  item: ["ytd-playlist-video-renderer"],
  // Les entrées suivantes sont cherchées À L'INTÉRIEUR d'un item.
  itemLink: ["a#video-title", "a#thumbnail"],
  itemTitle: ["#video-title"],
  itemChannel: ["ytd-channel-name a", "#channel-name a", "#byline a"],
  itemInfoSpans: ["#video-info span", "#metadata-line span"],
  itemProgress: [
    ".ytwThumbnailOverlayResumePlaybackRendererThumbnailOverlayResumePlaybackProgress", // vu le 2026-12-16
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
  // Entrées du menu ⋮ ouvert (dans le conteneur de popups de YouTube).
  popupMenuItem: [
    "ytd-popup-container ytd-menu-service-item-renderer",
    "ytd-popup-container ytd-menu-navigation-item-renderer",
    "ytd-popup-container yt-list-item-view-model",
    "ytd-popup-container tp-yt-paper-item",
  ],
  menuItemClickable: ["tp-yt-paper-item", '[role="menuitem"]', "button", '[role="button"]'],

  // ---------- Page vidéo (youtube.com/watch) ----------
  actionsRoot: ["ytd-watch-metadata #actions", "ytd-watch-flexy #actions"],
  // Cherchées À L'INTÉRIEUR de actionsRoot :
  actionRow: ["#top-level-buttons-computed", "#flexible-item-buttons"],
  overflowButton: [
    "ytd-menu-renderer > yt-button-shape#button-shape button",
    "ytd-menu-renderer > yt-icon-button#button button",
    "ytd-menu-renderer > yt-icon-button button",
  ],
  // Boîte « Enregistrer dans… » :
  saveOption: [
    "ytd-popup-container ytd-playlist-add-to-option-renderer",
    "ytd-popup-container toggleable-list-item-view-model",
    "ytd-popup-container yt-list-item-view-model",
  ],
  // Cherchée À L'INTÉRIEUR d'une option :
  saveOptionToggle: ["tp-yt-paper-checkbox", '[role="checkbox"]', "[aria-pressed]", "button", '[role="button"]'],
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

/* ---------- Données internes (.data) ---------- */

// Lit l'objet .data d'un composant YouTube (côté page, via wrappedJSObject).
WLM.raw = (el) => {
  try {
    const w = el && (el.wrappedJSObject || el);
    return (w && (w.data || w.__data?.data)) || null;
  } catch (_) {
    return null;
  }
};

// Texte d'un objet YouTube { simpleText } ou { runs: [{ text }] } ou { content }.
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
  // Item de playlist (playlistVideoRenderer). Renvoie null si .data illisible.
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
        setVideoId: d.setVideoId ? String(d.setVideoId) : null, // id de l'entrée dans la playlist
        title: WLM.ytText(d.title).trim(),
        channel: WLM.ytText(d.shortBylineText).trim(),
        progress,
        info,
        // Vidéos privées/supprimées (vu le 2026-12-16) : pas de champ isPlayable, ni chaîne, ni durée.
        playable:
          d.isPlayable === false || (d.isPlayable == null && !d.shortBylineText && !d.lengthSeconds) ? false : true,
      };
    } catch (_) {
      return null;
    }
  },

  // Entrée de menu ⋮ : est-ce « Retirer de cette playlist » ? Pour quelle vidéo ?
  // Renvoie { remove, videoId, setVideoId, playlistId } ou null si .data illisible.
  // Sur « À regarder plus tard », YouTube utilise ACTION_REMOVE_VIDEO + setVideoId (vu le 2026-12-16).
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

  // Option de la boîte « Enregistrer » : { playlistId, title, checked } ou null.
  saveOption(el) {
    const d = WLM.raw(el);
    if (!d) return null;
    // Nouvelle boîte (toggleable-list-item-view-model, vu le 2026-12-16) : pas de playlistId,
    // titre dans defaultListItem ; l'état réel est lu sur aria-pressed (isToggled = état initial seulement).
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

/* ---------- Indices de texte (toutes langues, en minuscules) ---------- */

WLM.TEXT = {
  // Début du libellé (aria-label ou texte) du bouton Enregistrer.
  saveLabels: ["enregistrer", "save", "speichern", "guardar", "salva", "salvar", "opslaan", "zapisz"],
  // Nom de la playlist « À regarder plus tard ».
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
  // Mots signalant une « date d'ajout » (plutôt que de mise en ligne).
  addedWords: ["ajouté", "ajoutée", "added", "hinzugefügt", "añadido", "agregado", "aggiunto", "adicionado"],
  // Un texte n'est lu comme une date que s'il contient l'un de ces marqueurs
  // (sinon « 1,3 M » vues serait pris pour « 3 m » = 3 mois).
  ageMarkers: ["il y a", "ago", "vor ", "hace", " fa", "há", "geleden", "temu"],
  // Unités relatives, mot entier (abréviations comprises) : [regex, nombre de jours].
  // YouTube FR abrège (vu le 2026-12-16) : « il y a 1 a », « il y a 3 m. », « il y a 12 h ».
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

// « il y a 3 m. », « il y a 1 a », « 3 months ago », « vor 3 Monaten »… → nombre de jours, ou null.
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
