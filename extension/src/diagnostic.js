"use strict";
/*
 * Diagnostic, started from the popup. Tests every selectors.js entry on the current
 * page and downloads a JSON file describing the page STRUCTURE: tags, ids, classes,
 * aria attributes and the shape of the internal data.
 * No titles, channel names, personal playlist names or displayed text.
 */
(() => {
  const SAFE_VALUE_KEYS = new Set(["action", "containsSelectedVideos", "isPlayable", "percentDurationWatched", "iconType", "style"]);
  // Normally absent in some cases (e.g. list fully loaded, new Save sheet): not a failure.
  const OPTIONAL = new Set(["continuation", "saveDialogClose"]);
  const ATTRS = new Set(["role", "type", "hidden", "page-subtype", "checked", "disabled", "is-empty"]);

  browser.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "wlm-diagnostic") return runDiagnostic();
    return undefined;
  });

  /* ---------- Helpers ---------- */

  function testKey(key, root) {
    const label = !root ? null : root.nodeType === 9 ? "document" : root.tagName.toLowerCase() + (root.id ? "#" + root.id : "");
    const res = { key, root: label, variants: [] };
    if (OPTIONAL.has(key)) res.optional = true;
    if (!root) {
      res.ok = false;
      res.reason = "no parent container";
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
        attrs[a.name] = isLabel && (priv || !isControl(el)) ? `<${a.value.length} chars>` : a.value.slice(0, 80);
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
    if (textLen) node.text = `<${textLen} chars>`;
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

  // Shape of the internal data: key names and types, never values (except an allow-list).
  function dataShape(obj, depth = 4, key = "") {
    try {
      if (obj == null) return null;
      const type = typeof obj;
      if (type !== "object") {
        if (SAFE_VALUE_KEYS.has(key)) return obj;
        if (key === "playlistId") return obj === "WL" ? "WL" : "<id>";
        return type;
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
      return "<unreadable>";
    }
  }

  const shapeOf = (el, depth = 4) => (el ? dataShape(WLM.raw(el), depth) : null);

  /* ---------- Playlist page ---------- */

  async function diagPlaylist(report) {
    const root = WLM.playlist.activeBrowse();
    const tests = report.selectors;
    tests.push(testKey("activeBrowse", document));
    tests.push(testKey("panelBefore", root));
    tests.push(testKey("panelAnchor", root));
    const p = document.getElementById("wlm-panel");
    if (p) {
      const r = p.getBoundingClientRect();
      report.checks.panel = {
        parent: p.parentElement ? p.parentElement.tagName.toLowerCase() + (p.parentElement.id ? "#" + p.parentElement.id : "") : null,
        floating: p.classList.contains("wlm-floating"),
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      };
    } else report.checks.panel = "absent";
    tests.push(testKey("playlistTitle", root));
    tests.push(testKey("item", root));
    tests.push(testKey("continuation", root));

    const items = WLM.qa("item", root);
    const first = items[0] || null;
    for (const k of ["itemLink", "itemTitle", "itemChannel", "itemInfoSpans", "itemMenuButton"]) tests.push(testKey(k, first));

    // Progress bar: look across the whole loaded list.
    const withBar = items.find((el) => WLM.q("itemProgress", el));
    const prog = testKey("itemProgress", withBar || first);
    prog.note = withBar ? "found on at least one item" : "no bar found on the loaded items";
    tests.push(prog);

    const parsed = items.slice(0, 50).map((el) => WLM.playlist.readItem(el));
    report.checks.itemsLoaded = items.length;
    report.checks.dataReadable = items.slice(0, 50).filter((el) => WLM.DATA.item(el)).length + " / " + Math.min(50, items.length);
    report.checks.withProgress = parsed.filter((x) => x.progress > 0).length;
    report.checks.withAge = parsed.filter((x) => x.ageDays != null).length;
    report.checks.unavailable = parsed.filter((x) => x.unavailable).length;
    // "views • date" line: YouTube UI text, digits masked (N).
    report.checks.infoSamples = items.slice(0, 5).map((el) => {
      const d = WLM.DATA.item(el);
      const texts = [...((d && d.info) || []), ...WLM.qa("itemInfoSpans", el).map((s) => s.textContent || "")];
      return texts.map((s) => s.replace(/\d/g, "N").trim()).filter(Boolean);
    });

    report.structure.firstItem = snap(first);
    report.data.firstItem = shapeOf(first, 5);
    const unav = items.find((el) => WLM.playlist.readItem(el).unavailable);
    if (unav) report.data.unavailableItem = shapeOf(unav, 3);

    // Items whose data fields differ from the majority (e.g. an undetected blocked video).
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

    // Opens the first item's ⋮ menu to check the "Remove" entry (without clicking it).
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
        tests.push(menu);
        if (entries) {
          report.checks.menuRemoveEntryByData = entries.filter((e) => WLM.DATA.menuRemove(e)?.remove).length;
          report.data.menuEntries = entries.map((e) => shapeOf(e, 6));
          report.structure.menu = snap(entries[0].parentElement, 6);
        }
        await WLM.closePopups();
      }
    }
  }

  /* ---------- Video page ---------- */

  async function diagWatch(report) {
    const tests = report.selectors;
    tests.push(testKey("actionsRoot", document));
    const root = WLM.qVisible("actionsRoot");
    tests.push(testKey("actionRow", root));
    tests.push(testKey("overflowButton", root));
    report.checks.saveButtonFound = !!(root && WLM.watch.findSaveButton(root));
    report.checks.ourButtonPresent = !!document.getElementById("wlm-wl-btn");
    report.structure.actions = snap(root, 9);

    if (!root || WLM.watch.isBusy()) return;
    WLM.setSilent(true);
    try {
      await WLM.watch.openSaveDialog(root);
      const opt = await WLM.waitFor(WLM.watch.findWLOption, 4000);
      tests.push(testKey("saveOption", document));
      tests.push(testKey("saveDialogClose", document));
      tests.push(testKey("openPopups", document));
      report.checks.watchLaterOptionFound = !!opt;
      if (opt) {
        tests.push(testKey("saveOptionToggle", opt));
        const so = WLM.DATA.saveOption(opt);
        report.checks.watchLaterFoundByData =
          !!so && (so.playlistId === "WL" || WLM.TEXT.watchLaterNames.includes(WLM.norm(so.title || "")));
        report.checks.watchLaterIsFirstOption = WLM.qaVisible("saveOption")[0] === opt;
        report.checks.checkedStateReadable = WLM.watch.readChecked(opt) !== null;
        report.data.watchLaterOption = shapeOf(opt, 4);
      }
      report.structure.saveDialog = snap(WLM.qVisible("openPopups"), 10);
    } catch (e) {
      report.errors.push("Save dialog: " + e.message);
    } finally {
      await WLM.closePopups();
      WLM.setSilent(false);
    }
  }

  /* ---------- Entry point ---------- */

  async function runDiagnostic() {
    const page = location.pathname === "/watch" ? "watch" : WLM.playlist.isWL() ? "watchlater" : "other";
    const report = {
      tool: "watchlater-manager",
      version: browser.runtime.getManifest().version,
      date: new Date().toISOString(),
      page,
      lang: document.documentElement.lang || "",
      browser: (navigator.userAgent.match(/(Firefox|Edg|Chrome)\/[\d.]+/) || [""])[0],
      selectors: [],
      checks: {},
      data: {},
      structure: {},
      errors: [],
    };
    try {
      if (page === "watch") await diagWatch(report);
      else if (page === "watchlater") await diagPlaylist(report);
      else report.errors.push(WLM.t("diagUnsupported"));
    } catch (e) {
      report.errors.push(String(e && e.message ? e.message : e));
    }
    const failed = report.selectors.filter((s) => !s.ok && !s.optional).map((s) => s.key);
    report.summary = { failed, errors: report.errors.length };

    const file = `wlm-diagnostic-${page}-${WLM.stamp()}.json`;
    WLM.download(file, JSON.stringify(report, null, 2), "application/json");
    WLM.toast(failed.length ? WLM.t("diagFailed", failed.length, failed.join(", "), file) : WLM.t("diagOk", file));
    return { page, file, failed, checks: report.checks, errors: report.errors };
  }
})();
