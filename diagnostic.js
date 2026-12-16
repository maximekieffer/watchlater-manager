"use strict";
/*
 * Diagnostic : lancé depuis le popup. Teste chaque entrée de selectors.js sur la
 * page courante et télécharge un fichier JSON avec la STRUCTURE de la page :
 * balises, ids, classes, attributs aria et forme des données internes.
 * Aucun titre, nom de chaîne, nom de playlist personnelle ni texte affiché.
 */
(() => {
  const SAFE_VALUE_KEYS = new Set(["action", "containsSelectedVideos", "isPlayable", "percentDurationWatched", "iconType", "style"]);
  // Absents normalement dans certains cas (ex. liste entièrement chargée) : pas un échec.
  // saveDialogClose : la nouvelle boîte Enregistrer n'a pas de bouton fermer (fermeture par Échap).
  const OPTIONAL = new Set(["continuation", "saveDialogClose"]);
  const ATTRS = new Set(["role", "type", "hidden", "page-subtype", "checked", "disabled", "is-empty"]);

  browser.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "wlm-diagnostic") return runDiagnostic();
    return undefined;
  });

  /* ---------- Outils ---------- */

  function testKey(key, root) {
    const label = !root ? null : root.nodeType === 9 ? "document" : root.tagName.toLowerCase() + (root.id ? "#" + root.id : "");
    const res = { key, root: label, variants: [] };
    if (OPTIONAL.has(key)) res.optional = true;
    if (!root) {
      res.ok = false;
      res.reason = "pas de conteneur parent";
      return res;
    }
    for (const s of WLM.SEL[key]) {
      const els = [...root.querySelectorAll(s)];
      res.variants.push({ selector: s, count: els.length, visible: els.filter(WLM.visible).length });
    }
    const first = res.variants.findIndex((v) => v.count > 0);
    res.matchedVariant = first;
    res.ok = first >= 0;
    return res;
  }

  function isControl(el) {
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute("role");
    return tag === "button" || role === "button" || role === "menuitem" || role === "checkbox";
  }

  function skeleton(el, depth, budget, privateZone = false) {
    if (!el || budget.n-- <= 0) return null;
    const node = { tag: el.tagName.toLowerCase() };
    if (el.id) node.id = el.id;
    const cls = el.getAttribute("class");
    if (cls) node.class = cls.trim().slice(0, 200);
    const priv = privateZone || el.matches(WLM.SEL.saveOption.join(","));
    const attrs = {};
    for (const a of el.attributes) {
      if (a.name.startsWith("aria-") || ATTRS.has(a.name)) {
        const isLabel = a.name === "aria-label" || a.name === "aria-description";
        attrs[a.name] = isLabel && (priv || !isControl(el)) ? `<${a.value.length} car.>` : a.value.slice(0, 80);
      } else if (a.name === "style") {
        const m = a.value.match(/width:\s*[\d.]+%/);
        if (m) attrs.style = m[0];
      } else if (a.name === "href") {
        attrs.href = a.value.replace(/\?.*$/, "?…");
      }
    }
    if (Object.keys(attrs).length) node.attrs = attrs;
    if (!WLM.visible(el)) node.invisible = true;
    let textLen = 0;
    for (const c of el.childNodes) if (c.nodeType === 3) textLen += c.textContent.trim().length;
    if (textLen) node.text = `<${textLen} car.>`;
    if (WLM.raw(el)) node.hasData = true;
    if (depth > 0 && el.children.length) {
      node.children = [...el.children]
        .slice(0, 30)
        .map((c) => skeleton(c, depth - 1, budget, priv))
        .filter(Boolean);
    }
    return node;
  }

  const snap = (el, depth = 8) => (el ? skeleton(el, depth, { n: 800 }) : null);

  // Forme des données internes : noms de clés et types, jamais les valeurs (sauf liste blanche).
  function dataShape(obj, depth = 4, key = "") {
    try {
      if (obj == null) return null;
      const t = typeof obj;
      if (t !== "object") {
        if (SAFE_VALUE_KEYS.has(key)) return obj;
        if (key === "playlistId") return obj === "WL" ? "WL" : "<id>";
        return t;
      }
      if (depth === 0) return "object";
      if (typeof obj.length === "number" && typeof obj !== "string") {
        return { _array: obj.length, first: obj.length ? dataShape(obj[0], depth - 1) : null };
      }
      const out = {};
      let n = 0;
      for (const k of Object.keys(obj)) {
        if (n++ > 60) {
          out._more = true;
          break;
        }
        out[k] = dataShape(obj[k], depth - 1, k);
      }
      return out;
    } catch (e) {
      return "<illisible>";
    }
  }

  const shapeOf = (el, depth = 4) => (el ? dataShape(WLM.raw(el), depth) : null);

  /* ---------- Page playlist ---------- */

  async function diagPlaylist(report) {
    const root = WLM.playlist.activeBrowse();
    const t = report.selectors;
    t.push(testKey("activeBrowse", document));
    t.push(testKey("panelBefore", root));
    t.push(testKey("panelAnchor", root));
    const p = document.getElementById("wlm-panel");
    if (p) {
      const r = p.getBoundingClientRect();
      report.checks.panel = {
        parent: p.parentElement ? p.parentElement.tagName.toLowerCase() + (p.parentElement.id ? "#" + p.parentElement.id : "") : null,
        floating: p.classList.contains("wlm-floating"),
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      };
    } else report.checks.panel = "absent";
    t.push(testKey("playlistTitle", root));
    t.push(testKey("item", root));
    t.push(testKey("continuation", root));

    const items = WLM.qa("item", root);
    const first = items[0] || null;
    for (const k of ["itemLink", "itemTitle", "itemChannel", "itemInfoSpans", "itemMenuButton"]) t.push(testKey(k, first));

    // Barre de progression : on cherche sur toute la liste chargée.
    const withBar = items.find((el) => WLM.q("itemProgress", el));
    const prog = testKey("itemProgress", withBar || first);
    prog.note = withBar ? "trouvée sur au moins un item" : "aucune barre trouvée sur les items chargés";
    t.push(prog);

    const parsed = items.slice(0, 50).map((el) => WLM.playlist.readItem(el));
    report.checks.itemsLoaded = items.length;
    report.checks.dataReadable = items.slice(0, 50).filter((el) => WLM.DATA.item(el)).length + " / " + Math.min(50, items.length);
    report.checks.withProgress = parsed.filter((p) => p.progress > 0).length;
    report.checks.withAge = parsed.filter((p) => p.ageDays != null).length;
    report.checks.unavailable = parsed.filter((p) => p.unavailable).length;
    // Ligne « vues • date » : texte d'interface YouTube, chiffres masqués (N).
    report.checks.infoSamples = items.slice(0, 5).map((el) => {
      const d = WLM.DATA.item(el);
      const texts = [...((d && d.info) || []), ...WLM.qa("itemInfoSpans", el).map((s) => s.textContent || "")];
      return texts.map((t) => t.replace(/\d/g, "N").trim()).filter(Boolean);
    });

    report.structure.firstItem = snap(first);
    report.data.firstItem = shapeOf(first, 5);
    const unav = items.find((el) => WLM.playlist.readItem(el).unavailable);
    if (unav) report.data.unavailableItem = shapeOf(unav, 3);

    // Items dont les champs de données diffèrent de la majorité (ex. vidéo bloquée non détectée).
    const keySets = items.map((el) => {
      try {
        const d = WLM.raw(el);
        return d ? Object.keys(d) : [];
      } catch (_) {
        return [];
      }
    });
    const freq = {};
    for (const ks of keySets) for (const k of ks) freq[k] = (freq[k] || 0) + 1;
    const half = items.length / 2;
    const common = Object.keys(freq).filter((k) => freq[k] > half);
    report.data.outliers = items
      .map((el, i) => {
        const ks = new Set(keySets[i]);
        const extra = [...ks].filter((k) => freq[k] <= half);
        const missing = common.filter((k) => !ks.has(k));
        if (!extra.length && !missing.length) return null;
        return {
          position: i + 1,
          flaggedUnavailable: WLM.playlist.readItem(el).unavailable,
          extra,
          missing,
          extraShape: Object.fromEntries(extra.map((k) => [k, dataShape(WLM.raw(el)[k], 4, k)])),
          isPlayable: WLM.raw(el)?.isPlayable,
        };
      })
      .filter(Boolean)
      .slice(0, 25);

    // Ouvre le menu ⋮ du premier item pour vérifier l'entrée « Retirer » (sans cliquer dessus).
    if (first && !WLM.playlist.isBusy()) {
      const btn = WLM.q("itemMenuButton", first);
      if (btn) {
        btn.click();
        const entries = await WLM.waitFor(() => {
          const v = WLM.qaVisible("popupMenuItem");
          return v.length ? v : null;
        }, 3000);
        const menu = testKey("popupMenuItem", document);
        menu.visibleAfterClick = entries ? entries.length : 0;
        t.push(menu);
        if (entries) {
          const removeByData = entries.filter((e) => WLM.DATA.menuRemove(e)?.remove).length;
          report.checks.menuRemoveEntryByData = removeByData;
          report.data.menuEntries = entries.map((e) => shapeOf(e, 6));
          report.structure.menu = snap(entries[0].parentElement, 6);
        }
        await WLM.closePopups();
      }
    }
  }

  /* ---------- Page vidéo ---------- */

  async function diagWatch(report) {
    const t = report.selectors;
    t.push(testKey("actionsRoot", document));
    const root = WLM.qVisible("actionsRoot");
    t.push(testKey("actionRow", root));
    t.push(testKey("overflowButton", root));
    report.checks.saveButtonFound = !!(root && WLM.watch.findSaveButton(root));
    report.checks.ourButtonPresent = !!document.getElementById("wlm-wl-btn");
    report.structure.actions = snap(root, 9);

    if (!root || WLM.watch.isBusy()) return;
    WLM.setSilent(true);
    try {
      await WLM.watch.openSaveDialog(root);
      const opt = await WLM.waitFor(WLM.watch.findWLOption, 4000);
      t.push(testKey("saveOption", document));
      t.push(testKey("saveDialogClose", document));
      t.push(testKey("openPopups", document));
      report.checks.watchLaterOptionFound = !!opt;
      if (opt) {
        t.push(testKey("saveOptionToggle", opt));
        const so = WLM.DATA.saveOption(opt);
        report.checks.watchLaterFoundByData =
          !!so && (so.playlistId === "WL" || WLM.TEXT.watchLaterNames.includes(WLM.norm(so.title || "")));
        report.checks.watchLaterIsFirstOption = WLM.qaVisible("saveOption")[0] === opt;
        report.checks.checkedStateReadable = WLM.watch.readChecked(opt) !== null;
        report.data.watchLaterOption = shapeOf(opt, 4);
      }
      const popup = WLM.qVisible("openPopups");
      report.structure.saveDialog = snap(popup, 10);
    } catch (e) {
      report.errors.push("Boîte Enregistrer : " + e.message);
    } finally {
      await WLM.closePopups();
      WLM.setSilent(false);
    }
  }

  /* ---------- Lancement ---------- */

  async function runDiagnostic() {
    const page = location.pathname === "/watch" ? "watch" : WLM.playlist.isWL() ? "watchlater" : "other";
    const report = {
      tool: "watchlater-manager",
      version: browser.runtime.getManifest().version,
      date: new Date().toISOString(),
      page,
      lang: document.documentElement.lang || "",
      firefox: (navigator.userAgent.match(/Firefox\/[\d.]+/) || [""])[0],
      selectors: [],
      checks: {},
      data: {},
      structure: {},
      errors: [],
    };
    try {
      if (page === "watch") await diagWatch(report);
      else if (page === "watchlater") await diagPlaylist(report);
      else report.errors.push("Page non prise en charge : ouvrez une vidéo ou la page À regarder plus tard.");
    } catch (e) {
      report.errors.push(String(e && e.message ? e.message : e));
    }
    const failed = report.selectors.filter((s) => !s.ok && !s.optional).map((s) => s.key);
    report.summary = { failed, errors: report.errors.length };

    const file = `wlm-diagnostic-${page}-${WLM.stamp()}.json`;
    WLM.download(file, JSON.stringify(report, null, 2), "application/json");
    WLM.toast(
      failed.length
        ? `Diagnostic : ${failed.length} sélecteur(s) en échec (${failed.join(", ")}). Fichier ${file} téléchargé.`
        : `Diagnostic : tous les sélecteurs répondent. Fichier ${file} téléchargé.`
    );
    return { page, file, failed, checks: report.checks, errors: report.errors };
  }
})();
