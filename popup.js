"use strict";

const WL_URL = "https://www.youtube.com/playlist?list=WL";
const $ = (id) => document.getElementById(id);

(async () => {
  // L'URL n'est visible que pour les onglets couverts par nos permissions (vidéo / playlist).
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
  $("where").textContent = {
    watch: "Vous êtes sur une page vidéo.",
    watchlater: "Vous êtes sur la page « À regarder plus tard ».",
    playlist: "Vous êtes sur une autre playlist (non gérée).",
    other: "Ni une vidéo, ni la page « À regarder plus tard ».",
  }[page];
  $("go").disabled = page === "watchlater";
  $("diag").disabled = !(page === "watch" || page === "watchlater");

  $("go").addEventListener("click", async () => {
    if (tab) await browser.tabs.update(tab.id, { url: WL_URL });
    else await browser.tabs.create({ url: WL_URL });
    window.close();
  });

  // Réglages + dernier nettoyage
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
    const when = new Date(r.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
    let txt = `${when} · ${r.modeLabel || r.mode}\n${r.removed} supprimée(s) sur ${r.planned}`;
    if (r.stopped) txt += " (arrêté)";
    if (r.error) txt += `\nErreur : ${r.error}`;
    $("last").textContent = txt;
    $("last").style.whiteSpace = "pre-wrap";
  }

  // Diagnostic
  $("diag").addEventListener("click", async () => {
    $("diag").disabled = true;
    $("diag-result").textContent = "Diagnostic en cours…";
    try {
      const res = await browser.tabs.sendMessage(tab.id, { type: "wlm-diagnostic" });
      if (!res) throw new Error("pas de réponse");
      $("diag-result").textContent = res.failed.length
        ? `${res.failed.length} sélecteur(s) en échec : ${res.failed.join(", ")}\nFichier : ${res.file} (dans Téléchargements)`
        : `Tous les sélecteurs répondent.\nFichier : ${res.file} (dans Téléchargements)`;
    } catch (e) {
      $("diag-result").textContent = "Le script n'est pas chargé sur cet onglet. Rechargez la page YouTube et réessayez.";
    } finally {
      $("diag").disabled = false;
    }
  });
})();
