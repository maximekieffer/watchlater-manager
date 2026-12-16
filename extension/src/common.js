"use strict";
/* Shared helpers (nothing here depends on YouTube's structure). */

// Chrome/Edge expose `chrome`, Firefox exposes `browser`.
if (typeof globalThis.browser === "undefined" && typeof globalThis.chrome !== "undefined") globalThis.browser = globalThis.chrome;

// Translated string from _locales (browser UI language, English by default).
WLM.t = (key, ...subs) => {
  try {
    return browser.i18n.getMessage(key, subs.map(String)) || key;
  } catch (_) {
    return key;
  }
};

WLM.sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Waits until fn() returns a truthy value; returns that value, or null after the timeout.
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
  // display:contents components have no box: look at their children.
  if (getComputedStyle(el).display === "contents") return [...el.children].some(WLM.visible);
  return false;
};

const sels = (key) => {
  const list = WLM.SEL[key];
  if (!list) throw new Error(`Unknown selector key: ${key}`);
  return list;
};

// First element found (first matching variant).
WLM.q = (key, root = document) => {
  if (!root) return null;
  for (const s of sels(key)) {
    const el = root.querySelector(s);
    if (el) return el;
  }
  return null;
};

// All elements of the first matching variant.
WLM.qa = (key, root = document) => {
  if (!root) return [];
  for (const s of sels(key)) {
    const els = root.querySelectorAll(s);
    if (els.length) return [...els];
  }
  return [];
};

// First VISIBLE element.
WLM.qVisible = (key, root = document) => {
  if (!root) return null;
  for (const s of sels(key)) {
    for (const el of root.querySelectorAll(s)) if (WLM.visible(el)) return el;
  }
  return null;
};

// VISIBLE elements of the first variant that has any.
WLM.qaVisible = (key, root = document) => {
  if (!root) return [];
  for (const s of sels(key)) {
    const els = [...root.querySelectorAll(s)].filter(WLM.visible);
    if (els.length) return els;
  }
  return [];
};

WLM.anyVisible = (key, root = document) => sels(key).some((s) => [...root.querySelectorAll(s)].some(WLM.visible));

// Clicks the clickable part of a menu entry.
WLM.clickMenuItem = (el) => (WLM.q("menuItemClickable", el) || el).click();

WLM.pressEscape = () => {
  const t = document.activeElement || document.body;
  for (const type of ["keydown", "keyup"]) {
    t.dispatchEvent(
      new KeyboardEvent(type, { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true })
    );
  }
};

// Closes open YouTube menus / dialogs. Returns true when everything is closed.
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

// Makes YouTube popups invisible (still clickable by the script).
WLM.setSilent = (on) => document.documentElement.classList.toggle("wlm-silent", !!on);

// Short-lived message at the bottom of the screen.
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

// Local file download (no network request: local blob URL).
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

// Element creation without innerHTML.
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
