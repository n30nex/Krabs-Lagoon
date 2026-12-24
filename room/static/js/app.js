import { loadLayout, loadPageState, state } from "./state.js";
import { renderAll } from "./render.js";
import { activeMode, matrix3dForQuad } from "./utils.js";

const screenIds = ["screen-chat", "screen-packets", "screen-nodes", "screen-health", "screen-radio", "screen-status"];
const panelByScreen = {
  "screen-chat": "chat",
  "screen-packets": "packets",
  "screen-nodes": "nodes",
  "screen-health": "health",
  "screen-radio": "radio",
  "screen-status": "observer"
};

function byId(id) {
  return document.getElementById(id);
}

function screenConfig(id) {
  return state.layout?.screens?.[activeMode()]?.[id] || state.layout?.screens?.desktop?.[id];
}

function projectScreen(el, config) {
  const shell = document.querySelector(".room-shell");
  if (!shell || !el || !config?.quad) return;
  const rect = shell.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const points = config.quad.map(([x, y]) => [x * rect.width, y * rect.height]);
  const width = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]);
  const height = Math.hypot(points[3][0] - points[0][0], points[3][1] - points[0][1]);
  const [left, right, top, bottom] = config.safeInset || [0.06, 0.06, 0.06, 0.06];
  el.style.left = "0px";
  el.style.top = "0px";
  el.style.width = `${width}px`;
  el.style.height = `${height}px`;
  el.style.transform = `matrix3d(${matrix3dForQuad(width, height, points).join(",")})`;
  el.style.setProperty("--safe-left", `${left * 100}%`);
  el.style.setProperty("--safe-right", `${right * 100}%`);
  el.style.setProperty("--safe-top", `${top * 100}%`);
  el.style.setProperty("--safe-bottom", `${bottom * 100}%`);
  el.style.setProperty("--font-scale", config.fontScale || 1);
  el.dataset.purpose = config.purpose || "";
}

function projectScreens() {
  if (!state.layout) return;
  const mode = activeMode();
  const shell = document.querySelector(".room-shell");
  if (shell) {
    const bg = state.layout.backgrounds?.[mode] || state.layout.backgrounds?.desktop;
    shell.style.backgroundImage = `url("${bg}?v=3")`;
  }
  for (const id of screenIds) projectScreen(byId(id), screenConfig(id));
}

function openZoom(panel, pushHistory = true) {
  if (!Object.values(panelByScreen).includes(panel)) return;
  if (!state.activePanel) state.invoker = document.activeElement;
  state.activePanel = panel;
  document.body.classList.add("zoom-open");
  byId("zoom-layer")?.setAttribute("aria-hidden", "false");
  for (const child of document.body.children) if (child.id !== "zoom-layer" && child.tagName !== "SCRIPT") child.inert = true;
  renderAll("zoom");
  if (pushHistory && location.hash !== `#panel-${panel}`) {
    history.pushState({ krabsPanel: panel }, "", `#panel-${panel}`);
  }
  requestAnimationFrame(() => byId("zoom-close")?.focus());
}

function closeZoom() {
  if (!state.activePanel) return;
  state.activePanel = null;
  document.body.classList.remove("zoom-open");
  for (const child of document.body.children) child.inert = false;
  state.invoker?.focus();
  byId("zoom-layer")?.setAttribute("aria-hidden", "true");
}

function requestCloseZoom() {
  if (history.state?.krabsPanel) history.back();
  else {
    history.replaceState(null, "", location.pathname + location.search);
    closeZoom();
  }
}

function syncZoomWithHash() {
  const panel = location.hash.startsWith("#panel-") ? location.hash.replace("#panel-", "") : "";
  if (panel) openZoom(panel, false);
  else closeZoom();
}

function setupScreenInteractions() {
  for (const id of screenIds) {
    const el = byId(id);
    const panel = panelByScreen[id];
    if (!el || !panel) continue;
    el.dataset.panel = panel;
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.addEventListener("click", () => openZoom(panel));
    el.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openZoom(panel);
      }
    });
  }
  byId("zoom-close")?.addEventListener("click", requestCloseZoom);
  byId("zoom-layer")?.addEventListener("click", event => {
    if (event.target?.id === "zoom-layer") requestCloseZoom();
  });
  window.addEventListener("keydown", event => {
    if (event.key === "Escape" && state.activePanel) requestCloseZoom();
    if (event.key === "Tab" && state.activePanel) { event.preventDefault(); byId("zoom-close").focus(); }
  });
  window.addEventListener("popstate", syncZoomWithHash);
}

function setMobileView(mode) {
  state.mobileView = mode === "room" ? "room" : "chat";
  document.body.classList.toggle("mobile-chat-first", state.mobileView === "chat");
  document.body.classList.toggle("mobile-room-view", state.mobileView === "room");
  byId("mobile-view-chat")?.setAttribute("aria-pressed", String(state.mobileView === "chat"));
  byId("mobile-view-room")?.setAttribute("aria-pressed", String(state.mobileView === "room"));
  localStorage.setItem("krabsMobileView", state.mobileView);
  if (state.mobileView === "room") requestAnimationFrame(projectScreens);
}

function setupMobileView() {
  const saved = localStorage.getItem("krabsMobileView");
  setMobileView(saved || "chat");
  byId("mobile-view-chat")?.addEventListener("click", () => setMobileView("chat"));
  byId("mobile-view-room")?.addEventListener("click", () => setMobileView("room"));
  byId("mobile-room-open")?.addEventListener("click", () => setMobileView("room"));
}

function setupReadableMode() {
  const setReadable = enabled => {
    document.body.classList.toggle("readable-mode", enabled);
    byId("mode-readable")?.setAttribute("aria-pressed", String(enabled));
    byId("mode-immersive")?.setAttribute("aria-pressed", String(!enabled));
    localStorage.setItem("krabsViewMode", enabled ? "readable" : "immersive");
  };
  byId("mode-readable")?.addEventListener("click", () => setReadable(true));
  byId("mode-immersive")?.addEventListener("click", () => setReadable(false));
  setReadable(localStorage.getItem("krabsViewMode") === "readable");
}

let busy = false;
async function refresh() {
  if (busy || document.hidden) return;
  busy = true;
  try {
    await loadPageState();
  } catch {
    state.offline = true;
  } finally {
    busy = false;
    renderAll("page");
    document.querySelector(".room-shell")?.classList.remove("loading");
  }
}

async function init() {
  setupScreenInteractions();
  setupMobileView();
  setupReadableMode();
  await loadLayout();
  projectScreens();
  await refresh();
  setInterval(refresh, 5000);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("online", refresh);
  window.addEventListener("resize", projectScreens, { passive: true });
  window.addEventListener("orientationchange", () => requestAnimationFrame(projectScreens));
  if (document.fonts) document.fonts.ready.then(projectScreens).catch(() => {});
  syncZoomWithHash();
}

init().catch(error => {
  console.error(error);
  document.querySelector(".room-shell")?.classList.remove("loading");
});
