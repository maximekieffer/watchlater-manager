"use strict";
/* Petits outils partagés (aucune dépendance à la structure de YouTube ici). */

WLM.sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Attend que fn() renvoie une valeur « vraie » ; renvoie cette valeur, ou null après timeout.
WLM.waitFor = async (fn, timeout = 3000, interval = 100) => {
  const end = Date.now() + timeout;
  for (;;) {
    let v = null;
    try {
      v = fn();
    } catch (_) {}
    if (v) return v;
    if (Date.now() > end) return null;
    await WLM.sleep(interval);
  }
};

WLM.visible = (el) => {
  if (!el || !el.isConnected) return false;
  if (el.getClientRects().length) return true;
  // Les composants en display:contents n'ont pas de boîte : on regarde leurs enfants.
  if (getComputedStyle(el).display === "contents") return [...el.children].some(WLM.visible);
  return false;
};

const sels = (key) => {
  const list = WLM.SEL[key];
  if (!list) throw new Error(`Clé de sélecteur inconnue : ${key}`);
  return list;
};

// Premier élément trouvé (première variante qui matche).
WLM.q = (key, root = document) => {
  if (!root) return null;
  for (const s of sels(key)) {
    const el = root.querySelector(s);
    if (el) return el;
  }
  return null;
};

// Tous les éléments de la première variante qui matche.
WLM.qa = (key, root = document) => {
  if (!root) return [];
  for (const s of sels(key)) {
    const els = root.querySelectorAll(s);
    if (els.length) return [...els];
  }
  return [];
};

// Premier élément VISIBLE.
WLM.qVisible = (key, root = document) => {
  if (!root) return null;
  for (const s of sels(key)) {
    for (const el of root.querySelectorAll(s)) if (WLM.visible(el)) return el;
  }
  return null;
};

// Éléments VISIBLES de la première variante qui en a.
WLM.qaVisible = (key, root = document) => {
  if (!root) return [];
  for (const s of sels(key)) {
    const els = [...root.querySelectorAll(s)].filter(WLM.visible);
    if (els.length) return els;
  }
  return [];
};

WLM.anyVisible = (key, root = document) => sels(key).some((s) => [...root.querySelectorAll(s)].some(WLM.visible));

// Clique sur la partie cliquable d'une entrée de menu.
WLM.clickMenuItem = (el) => (WLM.q("menuItemClickable", el) || el).click();

WLM.pressEscape = () => {
  const t = document.activeElement || document.body;
  for (const type of ["keydown", "keyup"]) {
    t.dispatchEvent(
      new KeyboardEvent(type, { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true })
    );
  }
};

// Ferme les menus / boîtes de dialogue YouTube ouverts. Renvoie true si tout est fermé.
WLM.closePopups = async () => {
  const closed = () => !WLM.anyVisible("openPopups");
  if (closed()) return true;
  const btn = WLM.qVisible("saveDialogClose");
  if (btn) btn.click();
  else WLM.pressEscape();
  if (await WLM.waitFor(closed, 1500)) return true;
  WLM.pressEscape();
  if (await WLM.waitFor(closed, 1000)) return true;
  const bd = WLM.qVisible("backdrop");
  if (bd) bd.click();
  return !!(await WLM.waitFor(closed, 1000));
};

// Rend les popups YouTube invisibles (mais toujours cliquables par le script).
WLM.setSilent = (on) => document.documentElement.classList.toggle("wlm-silent", !!on);

// Petit message temporaire en bas de l'écran.
WLM.toast = (msg, ms = 6000) => {
  let t = document.getElementById("wlm-toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "wlm-toast";
    document.body.append(t);
  }
  t.textContent = msg;
  t.classList.add("wlm-show");
  clearTimeout(WLM._toastTimer);
  WLM._toastTimer = setTimeout(() => t.classList.remove("wlm-show"), ms);
};

// Téléchargement local d'un fichier (aucune requête réseau : URL blob locale).
WLM.download = (filename, content, type) => {
  const blob = new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.style.display = "none";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};

WLM.stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");

// Création d'éléments sans innerHTML.
WLM.h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) el.append(k);
  return el;
};
