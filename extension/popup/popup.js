"use strict";

// Chrome/Edge expose `chrome`, Firefox exposes `browser`.
if (typeof globalThis.browser === "undefined" && typeof globalThis.chrome !== "undefined") globalThis.browser = globalThis.chrome;

const WL_URL = "https://www.youtube.com/playlist?list=WL";
const $ = (id) => document.getElementById(id);
const t = (key, ...subs) => browser.i18n.getMessage(key, subs.map(String)) || key;

// Static texts.
document.documentElement.lang = browser.i18n.getUILanguage();
for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);

(async () => {
  // The URL is only visible for tabs covered by our permissions (video / playlist).
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  let page = "other";
  if (tab && tab.url) {
    try {
      const u = new URL(tab.url);
      if (u.hostname === "www.youtube.com") {
        if (u.pathname === "/watch") page = "watch";
        else if (u.pathname === "/playlist" && u.searchParams.get("list") === "WL") page = "watchlater";
        else if (u.pathname === "/playlist") page = "playlist";
      }
    } catch (_) {}
  }
  $("where").textContent = t(
    { watch: "popupWhereWatch", watchlater: "popupWhereWL", playlist: "popupWherePlaylist", other: "popupWhereOther" }[page]
  );
  $("go").disabled = page === "watchlater";
  $("diag").disabled = !(page === "watch" || page === "watchlater");

  $("go").addEventListener("click", async () => {
    if (tab) await browser.tabs.update(tab.id, { url: WL_URL });
    else await browser.tabs.create({ url: WL_URL });
    window.close();
  });

  // Settings + last cleanup.
  const s = await browser.storage.local.get(["threshold", "pacing", "lastRun"]);
  $("threshold").value = s.threshold ?? 90;
  $("pacing").value = s.pacing ?? "normal";

  $("threshold").addEventListener("change", () => {
    const v = Math.min(100, Math.max(50, Math.round(Number($("threshold").value) || 90)));
    $("threshold").value = v;
    browser.storage.local.set({ threshold: v });
  });
  $("pacing").addEventListener("change", () => browser.storage.local.set({ pacing: $("pacing").value }));

  const r = s.lastRun;
  if (r) {
    const when = new Date(r.date).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
    let txt = `${when} · ${r.modeLabel || r.mode}\n${t("popupRunSummary", r.removed, r.planned)}`;
    if (r.stopped) txt += " " + t("popupRunStopped");
    if (r.error) txt += "\n" + t("popupRunError", r.error);
    $("last").textContent = txt;
  }

  // Diagnostic.
  $("diag").addEventListener("click", async () => {
    $("diag").disabled = true;
    $("diag-result").textContent = t("popupDiagRunning");
    try {
      const res = await browser.tabs.sendMessage(tab.id, { type: "wlm-diagnostic" });
      if (!res) throw new Error("no response");
      $("diag-result").textContent = res.failed.length
        ? t("popupDiagFailed", res.failed.length, res.failed.join(", "), res.file)
        : t("popupDiagOk", res.file);
    } catch (e) {
      $("diag-result").textContent = t("popupDiagNoScript");
    } finally {
      $("diag").disabled = false;
    }
  });
})();
