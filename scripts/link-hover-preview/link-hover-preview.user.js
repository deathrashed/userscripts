// ==UserScript==
// @name         Link Hover Preview
// @namespace    http://github.com/deathrashed/userscripts/link-hover-preview
// @version      6.6.6
// @description  Configurable link previews with activation modes, actions, specialized renderers, floating page view & settings panel
// @author       deathrashed
// @icon         https://cdn.jsdelivr.net/gh/selfhst/icons/svg/ties-link-sharing.svg
// @match        *://*/*
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @connect      *
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  // ═══════════════════════════════════════════════════════════════
  // DEFAULTS
  // ═══════════════════════════════════════════════════════════════
  const DEFAULTS = {
    icon: "https://cdn.jsdelivr.net/gh/selfhst/icons/svg/ties-link-sharing.svg",
    iconDark: "https://cdn.jsdelivr.net/gh/selfhst/icons/svg/ties-link-sharing-dark.svg",
    iconLight: "https://cdn.jsdelivr.net/gh/selfhst/icons/svg/ties-link-sharing-light.svg",

    // Activation: "always" | "modifier" | "click+modifier"
    activationMode: "modifier",
    modifierKey: "Alt",               // Alt | Control | Meta | Shift

    hoverDelay: 280,
    hideDelay: 180,
    requestTimeout: 7000,

    width: 360,
    maxImageHeight: 180,
    maxDescriptionLength: 180,

    followMouse: true,
    offsetX: 18,
    offsetY: 18,
    showActions: true,
    pinEnabled: true,

    // View mode: "card" | "floating"
    defaultView: "card",

    showDescription: true,
    showSiteName: true,
    showFavicon: true,

    skipExtensions: [".zip", ".rar", ".7z", ".exe", ".dmg", ".msi", ".mp3", ".wav", ".flac", ".ogg"],
    skipProtocols: ["javascript:", "mailto:", "tel:", "data:", "blob:"],
    excludeDomains: [],

    enableSpecialized: {
      youtube: true, twitter: true, github: true,
      image: true, pdf: true, reddit: true, wikipedia: true
    }
  };

  function loadConfig() {
    const saved = GM_getValue("config", {});
    return {
      ...DEFAULTS,
      ...saved,
      enableSpecialized: { ...DEFAULTS.enableSpecialized, ...(saved.enableSpecialized || {}) }
    };
  }

  let CONFIG = loadConfig();
  let isEnabled = GM_getValue("enabled", true);

  // ═══════════════════════════════════════════════════════════════
  // STATE
  // ═══════════════════════════════════════════════════════════════
  let isPinned = false;
  let isFollowing = true;          // temporarily disabled when mouse is over the preview
  let currentLink = null;
  let currentData = null;
  let currentRequest = null;
  let hoverTimer = null;
  let hideTimer = null;
  let lastMouseEvent = null;
  let currentView = CONFIG.defaultView; // "card" | "floating"

  const cache = new Map();

  const preferredIcon = window.matchMedia("(prefers-color-scheme: dark)").matches
    ? CONFIG.iconDark
    : CONFIG.iconLight;

  // ═══════════════════════════════════════════════════════════════
  // STYLES
  // ═══════════════════════════════════════════════════════════════
  GM_addStyle(`
    :root {
      --lp-bg: #ffffff;
      --lp-text: #111;
      --lp-muted: #555;
      --lp-border: #e2e2e2;
      --lp-shadow: 0 12px 32px rgba(0,0,0,0.14);
      --lp-radius: 12px;
      --lp-accent: #2563eb;
      --lp-btn-bg: #f4f4f5;
      --lp-btn-hover: #e4e4e7;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --lp-bg: #18181b;
        --lp-text: #f4f4f5;
        --lp-muted: #a1a1aa;
        --lp-border: #27272a;
        --lp-shadow: 0 12px 32px rgba(0,0,0,0.55);
        --lp-btn-bg: #27272a;
        --lp-btn-hover: #3f3f46;
      }
    }

    .lp-preview {
      position: absolute;
      z-index: 2147483646;
      width: ${CONFIG.width}px;
      max-width: calc(100vw - 24px);
      background: var(--lp-bg);
      color: var(--lp-text);
      border: 1px solid var(--lp-border);
      border-radius: var(--lp-radius);
      box-shadow: var(--lp-shadow);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 13.5px;
      line-height: 1.45;
      overflow: hidden;
      opacity: 0;
      transform: translateY(6px) scale(0.98);
      transition: opacity 0.15s ease, transform 0.15s ease;
      pointer-events: none;
      display: none;
    }
    .lp-preview.visible {
      display: block;
      opacity: 1;
      transform: translateY(0) scale(1);
      pointer-events: auto;
    }
    .lp-preview.pinned {
      box-shadow: 0 0 0 2px var(--lp-accent), var(--lp-shadow);
    }

    /* Floating page view */
    .lp-preview.floating {
      width: min(720px, 90vw);
      height: min(520px, 80vh);
      display: flex;
      flex-direction: column;
    }
    .lp-preview.floating .lp-iframe-wrap {
      flex: 1;
      position: relative;
      background: #111;
    }
    .lp-preview.floating iframe {
      width: 100%;
      height: 100%;
      border: none;
      background: white;
    }

    .lp-header {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px 0;
    }
    .lp-favicon {
      width: 16px;
      height: 16px;
      border-radius: 3px;
      flex-shrink: 0;
      object-fit: contain;
    }
    .lp-site {
      font-size: 12px;
      color: var(--lp-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .lp-img {
      display: block;
      width: 100%;
      max-height: ${CONFIG.maxImageHeight}px;
      object-fit: cover;
      background: #f0f0f0;
    }
    .lp-body { padding: 10px 12px 12px; }
    .lp-title {
      font-weight: 600;
      font-size: 14px;
      margin-bottom: 4px;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .lp-desc {
      color: var(--lp-muted);
      font-size: 12.5px;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .lp-youtube-thumb { position: relative; }
    .lp-youtube-play {
      position: absolute; inset: 0;
      display: flex; align-items: center; justify-content: center;
      background: rgba(0,0,0,0.35); color: white; font-size: 42px;
      pointer-events: none;
    }
    .lp-badge {
      display: inline-block;
      font-size: 11px; font-weight: 600;
      padding: 2px 7px; border-radius: 999px;
      background: var(--lp-btn-bg); color: var(--lp-muted);
      margin-bottom: 6px;
    }

    .lp-actions {
      display: flex; gap: 6px;
      padding: 0 12px 12px;
      border-top: 1px solid var(--lp-border);
      margin-top: 4px; padding-top: 10px;
    }
    .lp-btn {
      flex: 1; border: none;
      background: var(--lp-btn-bg); color: var(--lp-text);
      font-size: 12px; font-weight: 500;
      padding: 6px 8px; border-radius: 7px;
      cursor: pointer; transition: background 0.12s;
      position: relative;
    }
    .lp-btn:hover { background: var(--lp-btn-hover); }
    .lp-btn.primary { background: var(--lp-accent); color: white; }
    .lp-btn.primary:hover { filter: brightness(1.1); }
    .lp-btn kbd {
      font-size: 10px; opacity: 0.7;
      margin-left: 4px; font-family: inherit;
    }

    /* Tiny loader */
    .lp-loading, .lp-error {
      padding: 12px 14px;
      display: flex; align-items: center; gap: 10px;
      color: var(--lp-muted); font-size: 13px;
    }
    .lp-spinner {
      width: 14px; height: 14px;
      border: 2px solid var(--lp-border);
      border-top-color: var(--lp-accent);
      border-radius: 50%;
      animation: lp-spin 0.65s linear infinite;
      flex-shrink: 0;
    }
    @keyframes lp-spin { to { transform: rotate(360deg); } }
    .lp-brand-icon {
      width: 16px; height: 16px;
      object-fit: contain; flex-shrink: 0;
    }

    /* Settings panel (same as before) */
    .lp-settings-overlay {
      position: fixed; inset: 0; z-index: 2147483647;
      background: rgba(0,0,0,0.45);
      display: flex; align-items: center; justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    .lp-settings {
      background: var(--lp-bg); color: var(--lp-text);
      border-radius: 14px; box-shadow: var(--lp-shadow);
      width: 480px; max-width: 95vw; max-height: 90vh;
      overflow: hidden; display: flex; flex-direction: column;
    }
    .lp-settings-header {
      display: flex; align-items: center; justify-content: space-between;
      padding: 16px 20px; border-bottom: 1px solid var(--lp-border);
    }
    .lp-settings-header h2 {
      margin: 0; font-size: 17px; font-weight: 600;
      display: flex; align-items: center; gap: 10px;
    }
    .lp-settings-header img { width: 22px; height: 22px; }
    .lp-settings-close {
      background: none; border: none; font-size: 20px; cursor: pointer;
      color: var(--lp-muted); padding: 4px 8px; border-radius: 6px;
    }
    .lp-settings-close:hover { background: var(--lp-btn-bg); color: var(--lp-text); }
    .lp-settings-body { padding: 16px 20px; overflow-y: auto; flex: 1; }
    .lp-section { margin-bottom: 22px; }
    .lp-section-title {
      font-size: 12px; font-weight: 600; text-transform: uppercase;
      letter-spacing: 0.04em; color: var(--lp-muted); margin-bottom: 10px;
    }
    .lp-row {
      display: flex; align-items: center; justify-content: space-between;
      gap: 12px; margin-bottom: 10px;
    }
    .lp-row label { font-size: 13.5px; flex: 1; }
    .lp-row select, .lp-row input[type="number"] {
      background: var(--lp-btn-bg); border: 1px solid var(--lp-border);
      color: var(--lp-text); border-radius: 7px; padding: 5px 8px;
      font-size: 13px; min-width: 110px;
    }
    .lp-row input[type="checkbox"] {
      width: 16px; height: 16px; accent-color: var(--lp-accent);
    }
    .lp-settings-footer {
      padding: 14px 20px; border-top: 1px solid var(--lp-border);
      display: flex; gap: 8px; justify-content: flex-end;
    }
    .lp-settings-footer button {
      border: none; border-radius: 8px; padding: 8px 16px;
      font-size: 13px; font-weight: 500; cursor: pointer;
    }
    .lp-btn-save { background: var(--lp-accent); color: white; }
    .lp-btn-save:hover { filter: brightness(1.1); }
    .lp-btn-cancel { background: var(--lp-btn-bg); color: var(--lp-text); }
    .lp-btn-cancel:hover { background: var(--lp-btn-hover); }
    .lp-btn-reset { background: transparent; color: var(--lp-muted); margin-right: auto; }
    .lp-btn-reset:hover { color: var(--lp-text); }
  `);

  // ═══════════════════════════════════════════════════════════════
  // ELEMENTS
  // ═══════════════════════════════════════════════════════════════
  const tooltip = document.createElement("div");
  tooltip.className = "lp-preview";
  document.documentElement.appendChild(tooltip);

  // Stop following mouse while the cursor is over the preview
  tooltip.addEventListener("mouseenter", () => {
    isFollowing = false;
    clearTimeout(hideTimer);
  });
  tooltip.addEventListener("mouseleave", () => {
    if (!isPinned) {
      isFollowing = CONFIG.followMouse;
      hideTimer = setTimeout(hide, CONFIG.hideDelay);
    }
  });

  // ═══════════════════════════════════════════════════════════════
  // HELPERS
  // ═══════════════════════════════════════════════════════════════
  function isModifierHeld(e) {
    const key = CONFIG.modifierKey.toLowerCase();
    if (key === "alt") return e.altKey;
    if (key === "control" || key === "ctrl") return e.ctrlKey;
    if (key === "meta" || key === "cmd") return e.metaKey;
    if (key === "shift") return e.shiftKey;
    return false;
  }

  function shouldActivate(e, isClick = false) {
    if (!isEnabled) return false;
    switch (CONFIG.activationMode) {
      case "always": return true;
      case "modifier": return isModifierHeld(e);
      case "click+modifier": return isClick && isModifierHeld(e);
      default: return true;
    }
  }

  function shouldSkip(link) {
    if (!link?.href) return true;
    const href = link.href;
    try {
      const url = new URL(href, location.href);
      if (url.origin === location.origin && url.pathname === location.pathname && url.hash) return true;
      if (CONFIG.skipProtocols.some(p => href.toLowerCase().startsWith(p))) return true;
      const path = url.pathname.toLowerCase();
      if (CONFIG.skipExtensions.some(ext => path.endsWith(ext))) return true;
      if (CONFIG.excludeDomains.some(d => url.hostname === d || url.hostname.endsWith("." + d))) return true;
    } catch { return true; }
    return false;
  }

  function getFavicon(url) {
    try {
      return `https://www.google.com/s2/favicons?domain=${new URL(url).hostname}&sz=32`;
    } catch {
      return preferredIcon;
    }
  }

  function truncate(str, len) {
    if (!str) return "";
    return str.length > len ? str.slice(0, len).trim() + "…" : str;
  }

  function detectType(url) {
    try {
      const u = new URL(url);
      const host = u.hostname.replace(/^www\./, "");
      if (CONFIG.enableSpecialized.youtube && (host === "youtube.com" || host === "youtu.be" || host === "m.youtube.com")) return "youtube";
      if (CONFIG.enableSpecialized.twitter && (host === "twitter.com" || host === "x.com" || host === "mobile.twitter.com")) return "twitter";
      if (CONFIG.enableSpecialized.github && host === "github.com") return "github";
      if (CONFIG.enableSpecialized.reddit && (host === "reddit.com" || host === "old.reddit.com" || host === "www.reddit.com")) return "reddit";
      if (CONFIG.enableSpecialized.wikipedia && host.endsWith("wikipedia.org")) return "wikipedia";
      if (CONFIG.enableSpecialized.image && /\.(jpe?g|png|gif|webp|avif|svg)(\?|$)/i.test(u.pathname)) return "image";
      if (CONFIG.enableSpecialized.pdf && u.pathname.toLowerCase().endsWith(".pdf")) return "pdf";
    } catch {}
    return "generic";
  }

  // ═══════════════════════════════════════════════════════════════
  // METADATA + RENDER
  // ═══════════════════════════════════════════════════════════════
  function extractGeneric(html, url) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const get = (sels) => {
      for (const s of sels) {
        const el = doc.querySelector(s);
        if (el) {
          const v = el.getAttribute("content") || el.textContent;
          if (v?.trim()) return v.trim();
        }
      }
      return null;
    };
    return {
      type: "generic",
      title: truncate(get(['meta[property="og:title"]', 'meta[name="twitter:title"]']) || doc.querySelector("title")?.textContent || "No title", 90),
      description: CONFIG.showDescription ? truncate(get(['meta[property="og:description"]', 'meta[name="twitter:description"]', 'meta[name="description"]']), CONFIG.maxDescriptionLength) : null,
      image: get(['meta[property="og:image"]', 'meta[name="twitter:image"]', 'meta[name="twitter:image:src"]']),
      siteName: CONFIG.showSiteName ? (get(['meta[property="og:site_name"]']) || new URL(url).hostname) : null,
      favicon: CONFIG.showFavicon ? getFavicon(url) : preferredIcon,
      url
    };
  }

  function extractYouTube(url) {
    let id = null;
    try {
      const u = new URL(url);
      if (u.hostname.includes("youtu.be")) id = u.pathname.slice(1);
      else id = u.searchParams.get("v");
    } catch {}
    if (!id) return null;
    return {
      type: "youtube",
      title: "YouTube Video",
      image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      videoId: id,
      url,
      siteName: "YouTube",
      favicon: "https://www.youtube.com/favicon.ico"
    };
  }

  function renderActions(data) {
    if (!CONFIG.showActions) return "";
    return `
      <div class="lp-actions">
        <button class="lp-btn primary" data-action="open" title="Open (O)">Open <kbd>O</kbd></button>
        <button class="lp-btn" data-action="copy" title="Copy link (C)">Copy <kbd>C</kbd></button>
        <button class="lp-btn" data-action="float" title="Floating page (F)">Float <kbd>F</kbd></button>
        ${CONFIG.pinEnabled ? `<button class="lp-btn" data-action="pin" title="Pin (P)">${isPinned ? "Unpin" : "Pin"} <kbd>P</kbd></button>` : ""}
        <button class="lp-btn" data-action="close" title="Close (Esc)">✕</button>
      </div>`;
  }

  function renderGeneric(data) {
    const favicon = data.favicon || preferredIcon;
    return `
      ${data.image ? `<img class="lp-img" src="${data.image}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
      <div class="lp-header">
        <img class="lp-favicon" src="${favicon}" alt="" onerror="this.src='${preferredIcon}'">
        ${data.siteName ? `<div class="lp-site">${data.siteName}</div>` : ""}
      </div>
      <div class="lp-body">
        <div class="lp-title">${data.title}</div>
        ${data.description ? `<div class="lp-desc">${data.description}</div>` : ""}
      </div>
      ${renderActions(data)}`;
  }

  function renderYouTube(data) {
    return `
      <div class="lp-youtube-thumb">
        <img class="lp-img" src="${data.image}" alt="" loading="lazy">
        <div class="lp-youtube-play">▶</div>
      </div>
      <div class="lp-header">
        <img class="lp-favicon" src="${data.favicon}" alt="">
        <div class="lp-site">YouTube</div>
      </div>
      <div class="lp-body">
        <div class="lp-title">${data.title}</div>
        <div class="lp-desc">Click Open to watch</div>
      </div>
      ${renderActions(data)}`;
  }

  function renderImage(data) {
    return `
      <img class="lp-img" src="${data.url}" alt="" style="max-height: 320px; object-fit: contain;">
      <div class="lp-body">
        <div class="lp-title">Image</div>
        <div class="lp-desc">${data.url}</div>
      </div>
      ${renderActions(data)}`;
  }

  function renderPDF(data) {
    return `
      <div class="lp-body">
        <div class="lp-badge">PDF</div>
        <div class="lp-title">${data.title || "PDF Document"}</div>
        <div class="lp-desc">Click Open to view the document</div>
      </div>
      ${renderActions(data)}`;
  }

  function renderFloating(data) {
    // Arc-style floating page
    return `
      <div class="lp-header" style="padding-bottom: 8px;">
        <img class="lp-favicon" src="${data.favicon || preferredIcon}" alt="">
        <div class="lp-site" style="flex:1">${data.siteName || data.url}</div>
        <button class="lp-btn" data-action="close" style="flex:none;padding:4px 8px">✕</button>
      </div>
      <div class="lp-iframe-wrap">
        <iframe src="${data.url}" sandbox="allow-scripts allow-same-origin allow-popups allow-forms" loading="lazy"></iframe>
      </div>
      ${renderActions(data)}`;
  }

  function renderLoading() {
    tooltip.classList.remove("floating");
    tooltip.style.width = CONFIG.width + "px";
    tooltip.style.height = "auto";
    tooltip.innerHTML = `
      <div class="lp-loading">
        <div class="lp-spinner"></div>
        <span>Loading…</span>
      </div>`;
  }

  function renderError(msg = "Unable to load preview") {
    tooltip.classList.remove("floating");
    tooltip.innerHTML = `
      <div class="lp-error">
        <img class="lp-brand-icon" src="${preferredIcon}" alt="">
        <span>${msg}</span>
      </div>
      ${renderActions({ url: currentLink?.href })}`;
  }

  function render(data) {
    if (!data) { renderError(); return; }
    currentData = data;

    if (currentView === "floating") {
      tooltip.classList.add("floating");
      tooltip.style.width = "";
      tooltip.style.height = "";
      tooltip.innerHTML = renderFloating(data);
    } else {
      tooltip.classList.remove("floating");
      tooltip.style.width = CONFIG.width + "px";
      tooltip.style.height = "auto";

      switch (data.type) {
        case "youtube": tooltip.innerHTML = renderYouTube(data); break;
        case "image":   tooltip.innerHTML = renderImage(data); break;
        case "pdf":     tooltip.innerHTML = renderPDF(data); break;
        default:        tooltip.innerHTML = renderGeneric(data);
      }
    }

    // Wire buttons
    tooltip.querySelectorAll("[data-action]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleAction(btn.dataset.action, data);
      });
    });
  }

  // ═══════════════════════════════════════════════════════════════
  // ACTIONS + KEYBOARD ACCELERATORS
  // ═══════════════════════════════════════════════════════════════
  function handleAction(action, data) {
    const url = data?.url || currentLink?.href;
    if (!url && action !== "close") return;

    switch (action) {
      case "open":
        window.open(url, "_blank", "noopener");
        if (!isPinned) hide();
        break;
      case "copy":
        GM_setClipboard(url);
        break;
      case "float":
        currentView = "floating";
        render(data);
        break;
      case "pin":
        isPinned = !isPinned;
        tooltip.classList.toggle("pinned", isPinned);
        if (data) render(data);
        break;
      case "close":
        isPinned = false;
        currentView = CONFIG.defaultView;
        hide();
        break;
    }
  }

  // Keyboard accelerators when preview is visible
  document.addEventListener("keydown", (e) => {
    if (!tooltip.classList.contains("visible")) return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;

    const key = e.key.toLowerCase();
    if (key === "escape") {
      handleAction("close", currentData);
      e.preventDefault();
    } else if (key === "o") {
      handleAction("open", currentData);
      e.preventDefault();
    } else if (key === "c") {
      handleAction("copy", currentData);
      e.preventDefault();
    } else if (key === "f") {
      handleAction("float", currentData);
      e.preventDefault();
    } else if (key === "p" && CONFIG.pinEnabled) {
      handleAction("pin", currentData);
      e.preventDefault();
    }
  }, true);

  // ═══════════════════════════════════════════════════════════════
  // POSITION / SHOW / HIDE
  // ═══════════════════════════════════════════════════════════════
  function position(e) {
    if (!e) e = lastMouseEvent;
    if (!e || !isFollowing || isPinned) return;
    lastMouseEvent = e;

    let x = e.clientX + CONFIG.offsetX;
    let y = e.clientY + CONFIG.offsetY;

    const rect = tooltip.getBoundingClientRect();
    if (x + rect.width > window.innerWidth - 12) x = e.clientX - rect.width - 12;
    if (y + rect.height > window.innerHeight - 12) y = e.clientY - rect.height - 12;

    tooltip.style.left = `${Math.max(8, x)}px`;
    tooltip.style.top = `${Math.max(8, y)}px`;
  }

  function show() {
    isFollowing = CONFIG.followMouse;
    tooltip.classList.add("visible");
  }

  function hide() {
    if (isPinned) return;
    tooltip.classList.remove("visible", "floating");
    currentLink = null;
    currentData = null;
    currentView = CONFIG.defaultView;
    setTimeout(() => {
      if (!tooltip.classList.contains("visible")) tooltip.innerHTML = "";
    }, 200);
  }

  // ═══════════════════════════════════════════════════════════════
  // FETCH
  // ═══════════════════════════════════════════════════════════════
  async function fetchPreview(url) {
    if (cache.has(url)) return cache.get(url);
    const type = detectType(url);

    if (type === "youtube") {
      const data = extractYouTube(url);
      if (data) { cache.set(url, data); return data; }
    }
    if (type === "image") {
      const data = { type: "image", url, title: "Image" };
      cache.set(url, data); return data;
    }
    if (type === "pdf") {
      const data = { type: "pdf", url, title: url.split("/").pop() };
      cache.set(url, data); return data;
    }

    return new Promise((resolve) => {
      if (currentRequest) { try { currentRequest.abort(); } catch {} }
      currentRequest = GM_xmlhttpRequest({
        method: "GET", url, timeout: CONFIG.requestTimeout,
        onload: (res) => {
          currentRequest = null;
          if (res.status >= 200 && res.status < 400) {
            try {
              const data = extractGeneric(res.responseText, url);
              data.type = type;
              cache.set(url, data);
              resolve(data);
            } catch { resolve(null); }
          } else resolve(null);
        },
        onerror: () => { currentRequest = null; resolve(null); },
        ontimeout: () => { currentRequest = null; resolve(null); },
      });
    });
  }

  // ═══════════════════════════════════════════════════════════════
  // SETTINGS PANEL
  // ═══════════════════════════════════════════════════════════════
  function openSettings() {
    document.querySelector(".lp-settings-overlay")?.remove();

    const overlay = document.createElement("div");
    overlay.className = "lp-settings-overlay";
    overlay.innerHTML = `
      <div class="lp-settings">
        <div class="lp-settings-header">
          <h2><img src="${preferredIcon}" alt=""> Link Preview Settings</h2>
          <button class="lp-settings-close">×</button>
        </div>
        <div class="lp-settings-body">
          <div class="lp-section">
            <div class="lp-section-title">Activation</div>
            <div class="lp-row">
              <label>Mode</label>
              <select id="lp-activationMode">
                <option value="always">Always on hover</option>
                <option value="modifier">Hold modifier key</option>
                <option value="click+modifier">Click + modifier key</option>
              </select>
            </div>
            <div class="lp-row">
              <label>Modifier key</label>
              <select id="lp-modifierKey">
                <option value="Alt">Alt</option>
                <option value="Control">Ctrl</option>
                <option value="Meta">Meta / ⌘</option>
                <option value="Shift">Shift</option>
              </select>
            </div>
          </div>

          <div class="lp-section">
            <div class="lp-section-title">Timing & Size</div>
            <div class="lp-row"><label>Hover delay (ms)</label><input type="number" id="lp-hoverDelay" min="0" max="2000" step="50"></div>
            <div class="lp-row"><label>Preview width (px)</label><input type="number" id="lp-width" min="240" max="600" step="10"></div>
            <div class="lp-row"><label>Max image height (px)</label><input type="number" id="lp-maxImageHeight" min="80" max="400" step="10"></div>
          </div>

          <div class="lp-section">
            <div class="lp-section-title">Behavior</div>
            <div class="lp-row"><label>Follow mouse</label><input type="checkbox" id="lp-followMouse"></div>
            <div class="lp-row"><label>Show action buttons</label><input type="checkbox" id="lp-showActions"></div>
            <div class="lp-row"><label>Allow pinning</label><input type="checkbox" id="lp-pinEnabled"></div>
            <div class="lp-row">
              <label>Default view</label>
              <select id="lp-defaultView">
                <option value="card">Card</option>
                <option value="floating">Floating page</option>
              </select>
            </div>
          </div>

          <div class="lp-section">
            <div class="lp-section-title">Content</div>
            <div class="lp-row"><label>Show description</label><input type="checkbox" id="lp-showDescription"></div>
            <div class="lp-row"><label>Show site name</label><input type="checkbox" id="lp-showSiteName"></div>
            <div class="lp-row"><label>Show favicon</label><input type="checkbox" id="lp-showFavicon"></div>
          </div>
        </div>
        <div class="lp-settings-footer">
          <button class="lp-btn-reset">Reset to defaults</button>
          <button class="lp-btn-cancel">Cancel</button>
          <button class="lp-btn-save">Save</button>
        </div>
      </div>`;

    document.body.appendChild(overlay);

    // populate
    const $ = (id) => overlay.querySelector(id);
    $("#lp-activationMode").value = CONFIG.activationMode;
    $("#lp-modifierKey").value = CONFIG.modifierKey;
    $("#lp-hoverDelay").value = CONFIG.hoverDelay;
    $("#lp-width").value = CONFIG.width;
    $("#lp-maxImageHeight").value = CONFIG.maxImageHeight;
    $("#lp-followMouse").checked = CONFIG.followMouse;
    $("#lp-showActions").checked = CONFIG.showActions;
    $("#lp-pinEnabled").checked = CONFIG.pinEnabled;
    $("#lp-defaultView").value = CONFIG.defaultView;
    $("#lp-showDescription").checked = CONFIG.showDescription;
    $("#lp-showSiteName").checked = CONFIG.showSiteName;
    $("#lp-showFavicon").checked = CONFIG.showFavicon;

    const close = () => overlay.remove();
    overlay.querySelector(".lp-settings-close").onclick = close;
    overlay.querySelector(".lp-btn-cancel").onclick = close;
    overlay.addEventListener("click", e => { if (e.target === overlay) close(); });

    overlay.querySelector(".lp-btn-reset").onclick = () => {
      if (confirm("Reset all settings to defaults?")) {
        GM_setValue("config", {});
        location.reload();
      }
    };

    overlay.querySelector(".lp-btn-save").onclick = () => {
      const newConfig = {
        activationMode: $("#lp-activationMode").value,
        modifierKey: $("#lp-modifierKey").value,
        hoverDelay: Number($("#lp-hoverDelay").value),
        width: Number($("#lp-width").value),
        maxImageHeight: Number($("#lp-maxImageHeight").value),
        followMouse: $("#lp-followMouse").checked,
        showActions: $("#lp-showActions").checked,
        pinEnabled: $("#lp-pinEnabled").checked,
        defaultView: $("#lp-defaultView").value,
        showDescription: $("#lp-showDescription").checked,
        showSiteName: $("#lp-showSiteName").checked,
        showFavicon: $("#lp-showFavicon").checked,
      };
      GM_setValue("config", { ...CONFIG, ...newConfig });
      CONFIG = loadConfig();
      currentView = CONFIG.defaultView;
      close();
      alert("Settings saved.");
    };
  }

  // ═══════════════════════════════════════════════════════════════
  // MENU COMMANDS
  // ═══════════════════════════════════════════════════════════════
  GM_registerMenuCommand(isEnabled ? "✖ Disable Link Previews" : "✔ Enable Link Previews", () => {
    isEnabled = !isEnabled;
    GM_setValue("enabled", isEnabled);
    if (!isEnabled) { isPinned = false; hide(); }
    location.reload();
  });

  GM_registerMenuCommand("⚙ Open Settings", openSettings);

  GM_registerMenuCommand(
    `Mode: ${CONFIG.activationMode === "always" ? "Always" : CONFIG.activationMode === "modifier" ? "Hold " + CONFIG.modifierKey : "Click + " + CONFIG.modifierKey}`,
    () => {
      const modes = ["always", "modifier", "click+modifier"];
      const next = modes[(modes.indexOf(CONFIG.activationMode) + 1) % modes.length];
      CONFIG.activationMode = next;
      GM_setValue("config", { ...CONFIG, activationMode: next });
      location.reload();
    }
  );

  GM_registerMenuCommand("🗑 Clear Preview Cache", () => {
    cache.clear();
    alert("Preview cache cleared.");
  });

  // ═══════════════════════════════════════════════════════════════
  // EVENT HANDLERS
  // ═══════════════════════════════════════════════════════════════
  function onMouseOver(e) {
    if (CONFIG.activationMode === "click+modifier") return;
    if (!shouldActivate(e)) return;

    const link = e.target.closest("a");
    if (!link || shouldSkip(link) || link === currentLink) return;

    currentLink = link;
    clearTimeout(hideTimer);
    clearTimeout(hoverTimer);

    hoverTimer = setTimeout(async () => {
      renderLoading();
      position(e);
      show();
      const data = await fetchPreview(link.href);
      if (currentLink !== link) return;
      render(data);
      position(e);
    }, CONFIG.hoverDelay);
  }

  function onMouseMove(e) {
    if (!tooltip.classList.contains("visible")) return;
    if (isFollowing && !isPinned) position(e);
  }

  function onMouseOut(e) {
    if (isPinned) return;
    if (CONFIG.activationMode === "click+modifier") return;

    const link = e.target.closest("a");
    if (!link || link !== currentLink) return;
    if (e.relatedTarget && (link.contains(e.relatedTarget) || tooltip.contains(e.relatedTarget))) return;

    clearTimeout(hoverTimer);
    hideTimer = setTimeout(hide, CONFIG.hideDelay);
  }

  // ── click + modifier (fixed) ──────────────────────────────────
  // We listen on mousedown (capture) so we can preventDefault before the browser navigates
  function onMouseDown(e) {
    if (CONFIG.activationMode !== "click+modifier") return;
    if (e.button !== 0) return; // left click only
    if (!isModifierHeld(e)) return;

    const link = e.target.closest("a");
    if (!link || shouldSkip(link)) return;

    // Prevent the normal navigation
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    currentLink = link;
    currentView = CONFIG.defaultView;
    renderLoading();
    position(e);
    show();

    fetchPreview(link.href).then(data => {
      if (currentLink === link) {
        render(data);
        position(e);
      }
    });
  }

  // Also catch the click event as a safety net
  function onClick(e) {
    if (CONFIG.activationMode !== "click+modifier") return;
    if (!isModifierHeld(e)) return;
    const link = e.target.closest("a");
    if (link && !shouldSkip(link)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function onKeyUp(e) {
    if (CONFIG.activationMode !== "modifier") return;
    if (isPinned) return;
    const key = CONFIG.modifierKey.toLowerCase();
    const released =
      (key === "alt" && e.key === "Alt") ||
      (key === "control" && e.key === "Control") ||
      (key === "meta" && (e.key === "Meta" || e.key === "OS")) ||
      (key === "shift" && e.key === "Shift");
    if (released) hide();
  }

  document.addEventListener("mouseover", onMouseOver, true);
  document.addEventListener("mousemove", onMouseMove, true);
  document.addEventListener("mouseout", onMouseOut, true);
  document.addEventListener("mousedown", onMouseDown, true);   // important: capture + mousedown
  document.addEventListener("click", onClick, true);
  document.addEventListener("keyup", onKeyUp, true);

  window.addEventListener("scroll", () => { if (!isPinned) hide(); }, { passive: true });

  console.log(`[Advanced Link Preview] v3.3 | mode: ${CONFIG.activationMode}`);
})();