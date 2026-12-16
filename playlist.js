"use strict";
/* Panneau de nettoyage, page youtube.com/playlist?list=WL */
(() => {
  const PACING = { lent: [2500, 4000], normal: [1500, 2500], rapide: [1000, 1600] };
  const MODE_LABELS = {
    all: "Tout supprimer",
    watched: "Vues seulement",
    older: "Plus anciennes que N jours",
    unavailable: "Indisponibles seulement",
  };
  const settings = { mode: "watched", threshold: 90, days: 180, pacing: "normal" };

  let items = []; // instantané de la dernière analyse
  let analysed = false;
  let busy = false;
  let stopRequested = false;
  let panel = null;
  const ui = {};

  const isWL = () => location.pathname === "/playlist" && new URLSearchParams(location.search).get("list") === "WL";
  const activeBrowse = () => WLM.q("activeBrowse");

  /* ---------- Réglages ---------- */

  function clampSettings() {
    settings.threshold = Math.min(100, Math.max(50, Math.round(Number(settings.threshold) || 90)));
    settings.days = Math.max(1, Math.round(Number(settings.days) || 180));
    if (!MODE_LABELS[settings.mode]) settings.mode = "watched";
    if (!PACING[settings.pacing]) settings.pacing = "normal";
  }

  browser.storage.local
    .get(["mode", "threshold", "days", "pacing"])
    .then((s) => {
      for (const k of Object.keys(s)) if (s[k] != null) settings[k] = s[k];
      clampSettings();
      syncInputs();
      updatePreview();
    })
    .catch(() => {});

  browser.storage.onChanged.addListener((ch, area) => {
    if (area !== "local") return;
    let changed = false;
    for (const k of ["mode", "threshold", "days", "pacing"]) {
      if (ch[k] && ch[k].newValue != null && ch[k].newValue !== settings[k]) {
        settings[k] = ch[k].newValue;
        changed = true;
      }
    }
    if (changed) {
      clampSettings();
      syncInputs();
      updatePreview();
    }
  });

  const saveSettings = () =>
    browser.storage.local.set({ mode: settings.mode, threshold: settings.threshold, days: settings.days }).catch(() => {});

  /* ---------- Panneau ---------- */

  function buildPanel() {
    const h = WLM.h;
    ui.threshold = h("input", { type: "number", min: "50", max: "100", step: "1", class: "wlm-num", onchange: onInput });
    ui.days = h("input", { type: "number", min: "1", step: "1", class: "wlm-num", onchange: onInput });
    const radio = (value, ...label) =>
      h("label", { class: "wlm-mode" }, h("input", { type: "radio", name: "wlm-mode", value, onchange: onInput }), " ", ...label);

    ui.analyse = h("button", { type: "button", onclick: analyse }, "Analyser la liste");
    ui.exportBtn = h("button", { type: "button", onclick: exportCsv }, "Exporter la liste (CSV)");
    ui.run = h("button", { type: "button", class: "wlm-danger", onclick: run }, "Supprimer…");
    ui.stop = h("button", { type: "button", class: "wlm-stop", onclick: requestStop }, "Arrêter");
    ui.preview = h("div", { class: "wlm-preview" });
    ui.note = h("div", { class: "wlm-note" });
    ui.status = h("div", { class: "wlm-status" });

    panel = h(
      "div",
      { id: "wlm-panel" },
      h("div", { class: "wlm-title" }, "Nettoyeur · À regarder plus tard"),
      h(
        "div",
        { class: "wlm-modes" },
        radio("all", "Tout supprimer"),
        radio("watched", "Vues seulement (progression ≥ ", ui.threshold, " %)"),
        radio("older", "Plus anciennes que ", ui.days, " jours"),
        radio("unavailable", "Indisponibles seulement (supprimées ou privées)")
      ),
      h("div", { class: "wlm-buttons" }, ui.analyse, ui.exportBtn, ui.run, ui.stop),
      ui.preview,
      ui.note,
      ui.status
    );
    // Évite que les raccourcis clavier de YouTube réagissent à la saisie dans le panneau.
    panel.addEventListener("keydown", (e) => e.stopPropagation());
    syncInputs();
    refreshButtons();
    updatePreview();
  }

  function onInput() {
    const checked = panel.querySelector('input[name="wlm-mode"]:checked');
    if (checked) settings.mode = checked.value;
    settings.threshold = ui.threshold.value;
    settings.days = ui.days.value;
    clampSettings();
    syncInputs();
    saveSettings();
    updatePreview();
  }

  function syncInputs() {
    if (!panel) return;
    for (const r of panel.querySelectorAll('input[name="wlm-mode"]')) r.checked = r.value === settings.mode;
    ui.threshold.value = settings.threshold;
    ui.days.value = settings.days;
  }

  function refreshButtons() {
    if (!panel) return;
    ui.analyse.disabled = busy;
    ui.exportBtn.disabled = busy || !analysed;
    ui.run.disabled = busy || !analysed;
    ui.stop.disabled = !busy;
    for (const i of panel.querySelectorAll(".wlm-modes input")) i.disabled = busy;
  }

  function setStatus(msg, kind = "") {
    if (!ui.status) return;
    ui.status.textContent = msg;
    ui.status.dataset.kind = kind;
  }

  function fail(e) {
    console.warn("[Watch Later Manager]", e);
    setStatus("⚠ " + (e && e.message ? e.message : e), "error");
  }

  function ensurePanel() {
    const root = activeBrowse();
    if (!root) return;
    const before = WLM.q("panelBefore", root);
    const anchor = before ? null : WLM.q("panelAnchor", root);
    if (!before && !anchor) return;
    if (!panel) buildPanel();
    if (before) {
      if (panel.nextElementSibling !== before) before.before(panel);
    } else if (panel.parentElement !== anchor) anchor.prepend(panel);
    checkCovered();
  }

  // Si un élément de YouTube recouvre le panneau, on le passe en panneau flottant.
  function checkCovered() {
    if (busy || panel.classList.contains("wlm-floating")) return;
    const r = panel.getBoundingClientRect();
    if (!r.width || r.top < 70 || r.top > window.innerHeight - 20) return; // hors écran ou sous la barre du haut
    const hit = document.elementFromPoint(r.left + 24, r.top + 12);
    if (hit && !panel.contains(hit)) panel.classList.add("wlm-floating");
  }

  let wasWL = false;
  function tick() {
    if (isWL()) {
      ensurePanel();
      wasWL = true;
    } else if (wasWL) {
      wasWL = false;
      if (busy) stopRequested = true;
      if (panel) panel.remove();
      analysed = false;
      items = [];
      refreshButtons();
      updatePreview();
      setStatus("");
    }
  }
  setInterval(tick, 1000);
  document.addEventListener("yt-navigate-finish", () => setTimeout(tick, 300));
  tick();

  /* ---------- Lecture de la liste ---------- */

  function idFromHref(href) {
    if (!href) return null;
    try {
      return new URL(href, location.origin).searchParams.get("v");
    } catch (_) {
      return null;
    }
  }

  function itemId(el) {
    const d = WLM.DATA.item(el);
    if (d) return d.id;
    const link = WLM.q("itemLink", el);
    return idFromHref(link && link.getAttribute("href"));
  }

  function readItem(el) {
    const d = WLM.DATA.item(el); // source prioritaire
    const link = WLM.q("itemLink", el);
    const id = (d && d.id) || idFromHref(link && link.getAttribute("href"));
    const chEl = WLM.q("itemChannel", el);
    const title = (d && d.title) || (WLM.q("itemTitle", el)?.textContent || "").trim();
    const channel = (d && d.channel) || (chEl?.textContent || "").trim();

    const progEl = WLM.q("itemProgress", el);
    const domProgress = progEl ? parseFloat(progEl.style.width) || 0 : 0;
    const progress = Math.max((d && d.progress) || 0, domProgress);

    const texts = [...((d && d.info) || []), ...WLM.qa("itemInfoSpans", el).map((s) => s.textContent || "")];
    let ageDays = null;
    let ageSource = null;
    for (const t of texts) {
      const a = WLM.parseAge(t);
      if (a == null) continue;
      if (WLM.isAddedText(t)) {
        ageDays = a;
        ageSource = "added";
        break;
      }
      if (ageDays == null) {
        ageDays = a;
        ageSource = "upload";
      }
    }

    const bracketTitle = /^\s*\[.*\]\s*$/.test(title);
    const unavailable = (d && d.playable === false) || (bracketTitle && !channel);
    return {
      id,
      title,
      channel,
      url: id ? `https://www.youtube.com/watch?v=${id}` : "",
      progress,
      ageDays,
      ageSource,
      unavailable,
    };
  }

  function readItems() {
    const seen = new Set();
    const out = [];
    for (const el of WLM.qa("item", activeBrowse())) {
      const it = readItem(el);
      if (!it.id || seen.has(it.id)) continue;
      seen.add(it.id);
      out.push(it);
    }
    return out;
  }

  // Nombre de vidéos annoncé par l'en-tête (inclut les vidéos indisponibles masquées). null si illisible.
  function playlistTotal() {
    const root = activeBrowse();
    const header = WLM.q("playlistHeader", root);
    const d = WLM.raw(header);
    let t = "";
    try {
      t = WLM.ytText(d && d.numVideosText) || WLM.ytText(d && d.stats && d.stats[0]);
    } catch (_) {}
    if (!t) t = WLM.q("playlistStats", root)?.textContent || "";
    const m = t.match(/\d[\d\s.,  ]*/);
    if (!m) return null;
    const n = parseInt(m[0].replace(/\D/g, ""), 10);
    return Number.isFinite(n) ? n : null;
  }
  let announced = null;

  function findById(id) {
    return WLM.qa("item", activeBrowse()).find((el) => itemId(el) === id) || null;
  }

  // YouTube charge la liste par morceaux : on défile jusqu'en bas.
  async function loadAll() {
    const root = activeBrowse();
    if (!root) throw new Error("Page playlist introuvable (sélecteur « activeBrowse » dans selectors.js).");
    let last = -1;
    let stable = 0;
    let stuck = 0;
    for (let i = 0; i < 600; i++) {
      if (stopRequested) throw new Error("Arrêté pendant le chargement.");
      const list = WLM.qa("item", root);
      const n = list.length;
      setStatus(`Chargement de la liste… ${n} vidéos`);
      const hasMore = WLM.qa("continuation", root).length > 0;
      if (n === last) {
        if (!hasMore && ++stable >= 3) break;
        if (hasMore && ++stuck >= 15) break; // le chargement ne progresse plus
      } else {
        stable = 0;
        stuck = 0;
      }
      last = n;
      if (list.length) list[list.length - 1].scrollIntoView({ block: "end" });
      window.scrollTo(0, document.documentElement.scrollHeight);
      await WLM.sleep(900);
    }
    window.scrollTo(0, 0);
  }

  async function analyse() {
    if (busy) return;
    busy = true;
    stopRequested = false;
    analysed = false;
    refreshButtons();
    try {
      await loadAll();
      items = readItems();
      if (!items.length) {
        throw new Error("Aucune vidéo trouvée. Liste vide, ou sélecteur « item » à mettre à jour (lancez le Diagnostic).");
      }
      analysed = true;
      announced = playlistTotal();
      setStatus(
        announced && announced > items.length
          ? `${items.length} vidéos chargées (la playlist en annonce ${announced}).`
          : `${items.length} vidéos chargées.`
      );
    } catch (e) {
      fail(e);
    } finally {
      busy = false;
      stopRequested = false;
      refreshButtons();
      updatePreview();
    }
  }

  /* ---------- Sélection ---------- */

  function isTarget(it) {
    switch (settings.mode) {
      case "all":
        return true;
      case "watched":
        return !it.unavailable && it.progress >= settings.threshold;
      case "older":
        return it.ageDays != null && it.ageDays > settings.days;
      case "unavailable":
        return it.unavailable;
      default:
        return false;
    }
  }

  function modeLabel() {
    if (settings.mode === "watched") return `Vues seulement (≥ ${settings.threshold} %)`;
    if (settings.mode === "older") return `Plus anciennes que ${settings.days} jours`;
    return MODE_LABELS[settings.mode];
  }

  function updatePreview() {
    if (!ui.preview) return;
    if (!analysed) {
      ui.preview.textContent = "Cliquez sur « Analyser la liste » pour charger et compter les vidéos.";
      ui.note.textContent = "";
      return;
    }
    const n = items.filter(isTarget).length;
    ui.preview.textContent = `${n} vidéo${n > 1 ? "s" : ""} ${n > 1 ? "seront supprimées" : "sera supprimée"} sur ${items.length}.`;

    let note = "";
    if (settings.mode === "older") {
      const added = items.filter((i) => i.ageSource === "added").length;
      const unknown = items.filter((i) => i.ageDays == null).length;
      note =
        added > 0
          ? "Âge calculé d'après la date d'ajout à la liste."
          : "Âge calculé d'après la date de mise en ligne (la page n'affiche pas la date d'ajout).";
      if (unknown) note += ` ${unknown} vidéo(s) sans date lisible, ignorée(s).`;
    } else if (settings.mode === "watched") {
      const withBar = items.filter((i) => i.progress > 0).length;
      note = withBar
        ? `${withBar} vidéo(s) ont une barre de progression.`
        : "Aucune barre de progression détectée. Si c'est anormal, lancez le Diagnostic.";
    } else if (settings.mode === "unavailable") {
      note =
        "YouTube masque les vidéos indisponibles par défaut : menu ⋮ de la playlist → « Afficher les vidéos non disponibles », puis réanalysez.";
    }
    if (announced && announced > items.length) {
      const k = announced - items.length;
      note +=
        (note ? " " : "") +
        `⚠ ${k} vidéo(s) annoncée(s) mais non affichée(s), sans doute indisponibles et masquées par YouTube : ` +
        "menu ⋮ de la playlist → « Afficher les vidéos non disponibles », puis réanalysez.";
    }
    ui.note.textContent = note;
  }

  /* ---------- Export ---------- */

  function exportCsv() {
    if (!analysed) return;
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [
      ["titre", "chaine", "lien", "progression_pct", "age_jours", "source_age", "indisponible"],
      ...items.map((i) => [
        i.title,
        i.channel,
        i.url,
        Math.round(i.progress),
        i.ageDays == null ? "" : Math.round(i.ageDays),
        i.ageSource || "",
        i.unavailable ? "oui" : "non",
      ]),
    ];
    const csv = "﻿" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
    WLM.download(`watch-later-${WLM.stamp()}.csv`, csv, "text/csv;charset=utf-8");
    setStatus(`Export CSV : ${items.length} vidéos.`);
  }

  /* ---------- Suppression ---------- */

  function playlistName() {
    const fromTitle = document.title.replace(/^\(\d+\)\s*/, "").replace(/\s*[-–]\s*YouTube\s*$/i, "").trim();
    if (fromTitle) return fromTitle;
    return (WLM.q("playlistTitle", activeBrowse() || document)?.textContent || "").trim();
  }

  async function pacedSleep() {
    const [min, max] = PACING[settings.pacing] || PACING.normal;
    const end = Date.now() + min + Math.random() * (max - min);
    while (Date.now() < end && !stopRequested) await WLM.sleep(100);
  }

  // Retire une vidéo comme à la main : ⋮ puis « Retirer de <playlist> ».
  // Renvoie "removed", "missing" (déjà absente) ou "stopped".
  async function removeOne(id, name) {
    const el = findById(id);
    if (!el) return "missing";
    const setVideoId = WLM.DATA.item(el)?.setVideoId || null;
    el.scrollIntoView({ block: "center" });
    await WLM.sleep(300);

    const btn = WLM.q("itemMenuButton", el);
    if (!btn) throw new Error("Bouton ⋮ introuvable (sélecteur « itemMenuButton »). Lancez le Diagnostic.");
    btn.click();

    const entries = await WLM.waitFor(() => {
      const v = WLM.qaVisible("popupMenuItem");
      return v.length ? v : null;
    }, 3000);
    if (!entries) throw new Error("Le menu ⋮ ne s'est pas ouvert (sélecteur « popupMenuItem »). Lancez le Diagnostic.");

    let pick = null;
    // 1) Données internes : l'entrée dont l'action est « retirer cette vidéo ».
    const byData = entries.map((e) => ({ e, info: WLM.DATA.menuRemove(e) })).filter((x) => x.info && x.info.remove);
    if (byData.length === 1) {
      const info = byData[0].info;
      const wrongVideo =
        (info.videoId && info.videoId !== id) ||
        (info.setVideoId && setVideoId && info.setVideoId !== setVideoId) ||
        (info.playlistId && info.playlistId !== "WL");
      if (wrongVideo) {
        WLM.pressEscape();
        throw new Error("Le menu ouvert ne correspond pas à la vidéo visée. Arrêt par sécurité.");
      }
      pick = byData[0].e;
    } else {
      // 2) Secours : l'entrée qui contient le nom de la playlist.
      const n = WLM.norm(name);
      const byText = entries.filter((e) => WLM.norm(e.textContent).includes(n));
      if (byText.length === 1) pick = byText[0];
    }
    if (!pick) {
      WLM.pressEscape();
      throw new Error(`Entrée « Retirer de ${name} » introuvable dans le menu. Rien n'a été cliqué. Lancez le Diagnostic.`);
    }
    if (stopRequested) {
      WLM.pressEscape();
      return "stopped";
    }
    WLM.clickMenuItem(pick);

    const gone = await WLM.waitFor(() => !findById(id), 6000);
    if (!gone) throw new Error("La vidéo est toujours là après le clic. Arrêt par sécurité.");
    return "removed";
  }

  async function run() {
    if (busy || !analysed) return;
    const targets = items.filter(isTarget);
    if (!targets.length) {
      setStatus("Rien à supprimer pour ce mode.");
      return;
    }
    const name = playlistName();
    if (!name) {
      fail(new Error("Nom de la playlist introuvable."));
      return;
    }
    // Confirmation obligatoire : la suppression est irréversible.
    const ok = window.confirm(
      `Mode : ${modeLabel()}\n\n${targets.length} vidéo(s) seront retirées de « ${name} » sur ${items.length}.\n\n` +
        "Cette action est irréversible. Continuer ?"
    );
    if (!ok) {
      setStatus("Annulé, rien n'a été supprimé.");
      return;
    }

    busy = true;
    stopRequested = false;
    refreshButtons();
    let removed = 0;
    let missing = 0;
    let error = null;
    try {
      for (const t of targets) {
        if (stopRequested) break;
        const r = await removeOne(t.id, name);
        if (r === "stopped") break;
        if (r === "missing") missing++;
        if (r === "removed") removed++;
        items = items.filter((i) => i.id !== t.id);
        setStatus(`Supprimées ${removed} / ${targets.length}`);
        if (removed + missing < targets.length) await pacedSleep();
      }
    } catch (e) {
      error = e;
    } finally {
      const stopped = stopRequested && removed + missing < targets.length;
      busy = false;
      stopRequested = false;
      let msg;
      if (error) msg = `⚠ Arrêt après ${removed} suppression(s) : ${error.message}`;
      else if (stopped) msg = `Arrêté : ${removed} supprimée(s) sur ${targets.length} prévues.`;
      else msg = `Terminé : ${removed} supprimée(s) sur ${targets.length}.`;
      if (missing) msg += ` ${missing} déjà absente(s).`;
      setStatus(msg, error ? "error" : "done");
      if (error) console.warn("[Watch Later Manager]", error);
      browser.storage.local
        .set({
          lastRun: {
            date: Date.now(),
            mode: settings.mode,
            modeLabel: modeLabel(),
            removed,
            planned: targets.length,
            stopped,
            error: error ? error.message : null,
          },
        })
        .catch(() => {});
      refreshButtons();
      updatePreview();
    }
  }

  function requestStop() {
    if (!busy) return;
    stopRequested = true;
    setStatus("Arrêt demandé…");
  }

  // Pour le diagnostic.
  WLM.playlist = { isWL, activeBrowse, readItem, isBusy: () => busy };
})();
