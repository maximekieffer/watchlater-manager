"use strict";
/* "Watch later" button under videos, page youtube.com/watch */
(() => {
  const t = WLM.t;
  const ICON_CLOCK =
    "M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z";
  const ICON_CHECK = "M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z";

  let wrap = null;
  let btn = null;
  let path = null;
  let currentId = null;
  let saved = null; // true / false / null (unknown)
  let busy = false;
  let errorMsg = null;
  let detectTimer = null;

  const isWatch = () => location.pathname === "/watch";
  const videoId = () => new URLSearchParams(location.search).get("v");

  /* ---------- Button ---------- */

  function makeButton() {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "24");
    svg.setAttribute("height", "24");
    svg.setAttribute("aria-hidden", "true");
    path = document.createElementNS(NS, "path");
    svg.append(path);
    btn = WLM.h("button", { id: "wlm-wl-btn", type: "button" }, svg);
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      run("toggle");
    });
    wrap = WLM.h("div", { id: "wlm-wl-wrap" }, btn);
    render();
  }

  function render() {
    if (!btn) return;
    path.setAttribute("d", saved === true && !busy ? ICON_CHECK : ICON_CLOCK);
    btn.classList.toggle("wlm-busy", busy);
    btn.classList.toggle("wlm-on", saved === true);
    btn.classList.toggle("wlm-unknown", saved === null);
    btn.classList.toggle("wlm-error", !!errorMsg);
    const label = saved === true ? t("wlRemove") : t("wlAdd");
    btn.title = busy ? "…" : errorMsg ? t("wlError", errorMsg) : label;
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-pressed", saved === true ? "true" : "false");
  }

  function findSaveButton(root) {
    for (const b of root.querySelectorAll("button")) {
      if (b.id === "wlm-wl-btn" || !WLM.visible(b)) continue;
      const label = WLM.norm(b.getAttribute("aria-label") || b.textContent);
      if (WLM.TEXT.saveLabels.some((l) => label.startsWith(l))) return b;
    }
    return null;
  }

  function ensureButton() {
    const root = WLM.qVisible("actionsRoot");
    if (!root) return;
    if (!wrap) makeButton();
    const save = findSaveButton(root);
    if (save) {
      const host = save.closest("yt-button-view-model, ytd-button-renderer") || save;
      if (host.nextElementSibling !== wrap) host.after(wrap);
    } else {
      const row = WLM.q("actionRow", root);
      if (row && wrap.parentElement !== row) row.append(wrap);
    }
  }

  /* ---------- Save dialog ---------- */

  async function openSaveDialog(root) {
    const save = findSaveButton(root);
    if (save) {
      save.click();
      return;
    }
    // Narrow window: "Save" is hidden in the "…" menu.
    const more = WLM.qVisible("overflowButton", root);
    if (!more) throw new Error(t("errNoSaveButton"));
    more.click();
    const entries = await WLM.waitFor(() => {
      const v = WLM.qaVisible("popupMenuItem");
      return v.length ? v : null;
    }, 2500);
    const entry = entries && entries.find((e) => WLM.TEXT.saveLabels.some((l) => WLM.norm(e.textContent).startsWith(l)));
    if (!entry) {
      WLM.pressEscape();
      throw new Error(t("errNoSaveEntry"));
    }
    WLM.clickMenuItem(entry);
  }

  // Finds the "Watch later" option: by data, by name, then by position (first).
  function findWLOption() {
    const opts = WLM.qaVisible("saveOption");
    if (!opts.length) return null;
    const isWLName = (s) => WLM.TEXT.watchLaterNames.some((n) => WLM.norm(s) === n);
    const byData = opts.find((o) => {
      const d = WLM.DATA.saveOption(o);
      return d && (d.playlistId === "WL" || (d.title && isWLName(d.title)));
    });
    if (byData) return byData;
    const byName = opts.find((o) => {
      const s = WLM.norm(o.textContent);
      return WLM.TEXT.watchLaterNames.some((n) => s.includes(n));
    });
    return byName || opts[0];
  }

  function readChecked(opt) {
    for (const n of [opt, ...opt.querySelectorAll("[aria-checked], [aria-pressed]")]) {
      const v = n.getAttribute("aria-checked") ?? n.getAttribute("aria-pressed");
      if (v === "true") return true;
      if (v === "false") return false;
    }
    const cb = opt.querySelector("tp-yt-paper-checkbox");
    if (cb) return cb.hasAttribute("checked");
    const d = WLM.DATA.saveOption(opt);
    return d && d.checked != null ? d.checked : null;
  }

  // action: "read" (detect the state) or "toggle" (add / remove).
  async function run(action) {
    if (busy || !isWatch()) return;
    const id = videoId();
    busy = true;
    errorMsg = null;
    render();
    WLM.setSilent(true);
    try {
      const root = WLM.qVisible("actionsRoot");
      if (!root) throw new Error(t("errNoActions"));
      await openSaveDialog(root);
      const opt = await WLM.waitFor(findWLOption, 4000);
      if (!opt) throw new Error(t("errNoWLOption"));
      let cur = readChecked(opt);
      if (cur === null) throw new Error(t("errStateUnreadable"));
      if (action === "toggle") {
        const want = !cur;
        (WLM.q("saveOptionToggle", opt) || opt).click();
        const res = await WLM.waitFor(() => {
          const o = findWLOption();
          if (!o) return "closed"; // some versions close the dialog by themselves
          return readChecked(o) === want ? "ok" : null;
        }, 3000);
        if (!res) throw new Error(t("errNotConfirmed"));
        cur = want;
      }
      if (videoId() === id) saved = cur;
    } catch (e) {
      errorMsg = e.message;
      console.warn("[Watch Later Manager]", e);
    } finally {
      await WLM.closePopups();
      WLM.setSilent(false);
      busy = false;
      render();
    }
  }

  /* ---------- Navigation ---------- */

  function scheduleDetect(attempt = 0) {
    clearTimeout(detectTimer);
    detectTimer = setTimeout(() => {
      if (!isWatch() || videoId() !== currentId) return;
      if (busy || !wrap || !wrap.isConnected) {
        if (attempt < 5) scheduleDetect(attempt + 1);
        return;
      }
      run("read");
    }, 2000);
  }

  function tick() {
    if (!isWatch()) {
      if (wrap) wrap.remove();
      currentId = null;
      return;
    }
    ensureButton();
    const id = videoId();
    if (id !== currentId) {
      currentId = id;
      saved = null;
      errorMsg = null;
      render();
      scheduleDetect();
    }
  }

  setInterval(tick, 1000);
  document.addEventListener("yt-navigate-finish", () => setTimeout(tick, 300));
  tick();

  // For the diagnostic.
  WLM.watch = { isWatch, findSaveButton, openSaveDialog, findWLOption, readChecked, isBusy: () => busy };
})();
