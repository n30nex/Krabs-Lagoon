import { LagoonApi } from "./krabs-lagoon/api.js";
import { deriveStatus, formatAge, formatWindow, normalizeSnapshot } from "./krabs-lagoon/normalize.js";
import { buildLayout } from "./krabs-lagoon/layout.js";
import { DEFAULT_URL_STATE, parseUrlState, serializeUrlState, updateBrowserUrl } from "./krabs-lagoon/url-state.js";
import { LagoonRenderer } from "./krabs-lagoon/renderer.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const now = () => Date.now();

const elements = {
  banner: $("#data-banner"),
  stateIcon: $("#data-state-icon"),
  stateTitle: $("#data-state-title"),
  stateDetail: $("#data-state-detail"),
  retry: $("#retry-button"),
  live: $("#status-live"),
  metricVisible: $("#metric-visible"),
  metricLinks: $("#metric-links"),
  metricNetwork: $("#metric-network"),
  canvasState: $("#canvas-state"),
  canvasSummary: $("#canvas-summary"),
  search: $("#search-input"),
  window: $("#window-select"),
  status: $("#status-select"),
  evidence: $("#evidence-select"),
  links: $("#links-select"),
  roleInputs: $$("input[name=role]"),
  roleSummary: $("#role-summary-list"),
  nodeList: $("#node-list"),
  nodeResults: $("#node-results-summary"),
  loadMore: $("#load-more-nodes"),
  sort: $("#sort-select"),
  inspectorTitle: $("#inspector-title"),
  inspectorContent: $("#inspector-content"),
  inspectorActions: $("#inspector-actions"),
  inspectorClose: $("#inspector-close"),
  focusNode: $("#focus-node"),
  showNeighbours: $("#show-neighbours"),
  copyNodeLink: $("#copy-node-link"),
  clearSelection: $("#clear-selection"),
  activityVisible: $("#activity-visible"),
  activityObserver: $("#activity-observer"),
  activityNetwork: $("#activity-network"),
  activityGraph: $("#activity-graph"),
  snapshotStrip: $("#snapshot-strip"),
  help: $("#help-dialog"),
  choice: $("#choice-dialog"),
  choiceList: $("#choice-list"),
  share: $("#share-dialog"),
  shareUrl: $("#share-url"),
};

const parsed = parseUrlState();
if (innerWidth < 768 && !new URLSearchParams(location.search).has("links")) parsed.links = "focus";
const state = {
  ...parsed,
  snapshot: null,
  lastGood: null,
  layout: null,
  visibleNodes: [],
  visibleLinks: [],
  failedCapabilities: [],
  fetchedAt: 0,
  lastAttemptAt: 0,
  transportState: "loading",
  confirmedEmpty: false,
  retryAttempt: 0,
  retryTimer: 0,
  freshnessTimer: 0,
  refreshDueAt: 0,
  batchSize: 50,
  sort: "seen",
  isolateNeighbours: false,
  selectedId: parsed.nodeId,
  hoveredId: "",
  paused: false,
  destroyed: false,
  selectionInvoker: null,
  lastAnnouncement: "",
};

const api = new LagoonApi();
const renderer = new LagoonRenderer($("#lagoon-canvas"), {
  onSelect: (publicId, invoker) => selectNode(publicId, { invoker, push: true, focus: false }),
  onHover: (publicId) => {
    state.hoveredId = publicId;
    renderInspector(publicId || state.selectedId, { preview: Boolean(publicId && publicId !== state.selectedId) });
  },
  onCluster: (cluster, invoker) => {
    state.cluster = cluster;
    state.selectionInvoker = invoker;
    renderer.focusCluster(cluster);
    applyFilters({ updateUrl: true, push: true });
    announce(`${cluster} neighbourhood focused`);
  },
  onDisambiguate: showChoices,
  onAssets: (assets) => {
    if (assets.failed.length) elements.snapshotStrip.textContent = `Optional art unavailable (${assets.failed.join(", ")}); simple shapes remain available.`;
  },
});

renderer.loadAssets();
syncControlsFromState();
installControls();
setView(state.view, { updateUrl: false });
renderStatus();
refreshData({ manual: false });

function syncControlsFromState() {
  elements.search.value = state.query;
  elements.window.value = String(state.windowMinutes);
  elements.status.value = state.status;
  elements.evidence.value = state.evidence;
  elements.links.value = state.links;
  elements.roleInputs.forEach((input) => { input.checked = state.roles.includes(input.value); });
}

function installControls() {
  let searchTimer = 0;
  elements.search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    state.query = [...elements.search.value].slice(0, 64).join("");
    searchTimer = setTimeout(() => applyFilters({ updateUrl: true }), 150);
  });
  elements.window.addEventListener("change", () => { state.windowMinutes = Number(elements.window.value); applyFilters({ updateUrl: true }); });
  elements.status.addEventListener("change", () => { state.status = elements.status.value; applyFilters({ updateUrl: true }); });
  elements.evidence.addEventListener("change", () => { state.evidence = elements.evidence.value; applyFilters({ updateUrl: true }); });
  elements.links.addEventListener("change", () => { state.links = elements.links.value; applyFilters({ updateUrl: true }); });
  elements.roleInputs.forEach((input) => input.addEventListener("change", () => {
    state.roles = elements.roleInputs.filter((candidate) => candidate.checked).map((candidate) => candidate.value).sort();
    applyFilters({ updateUrl: true });
  }));
  $("#filter-form").addEventListener("reset", (event) => {
    event.preventDefault();
    Object.assign(state, { windowMinutes: 60, roles: [], status: "all", evidence: "all", links: innerWidth < 768 ? "focus" : "all", cluster: "", query: "" });
    syncControlsFromState();
    applyFilters({ updateUrl: true });
    announce("Filters reset");
  });

  elements.retry.addEventListener("click", () => refreshData({ manual: true }));
  $("#zoom-in").addEventListener("click", () => renderer.zoomBy(1.2));
  $("#zoom-out").addEventListener("click", () => renderer.zoomBy(1 / 1.2));
  $("#fit-button").addEventListener("click", () => renderer.fit());
  $("#pause-button").addEventListener("click", () => {
    state.paused = !state.paused;
    renderer.setPaused(state.paused);
    const button = $("#pause-button");
    button.setAttribute("aria-pressed", String(state.paused));
    button.textContent = state.paused ? "Resume motion" : "Pause motion";
    announce(state.paused ? "Motion paused; data continues to refresh" : "Motion resumed");
  });
  $("#fullscreen-button").addEventListener("click", async () => {
    if (!document.fullscreenEnabled) { announce("Full screen is unavailable in this browser"); return; }
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await $(".lagoon-workspace").requestFullscreen();
    } catch { announce("Full screen could not be opened"); }
  });
  document.addEventListener("fullscreenchange", () => {
    $("#fullscreen-button").textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
    renderer.scheduleResize();
  });

  $$('[role="tab"][data-view]').forEach((tab) => {
    tab.addEventListener("click", () => setView(tab.dataset.view, { updateUrl: true, push: true }));
    tab.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      const siblings = $$('[role="tab"][data-view]', tab.parentElement);
      let index = siblings.indexOf(tab);
      if (event.key === "Home") index = 0;
      else if (event.key === "End") index = siblings.length - 1;
      else index = (index + (event.key === "ArrowRight" ? 1 : -1) + siblings.length) % siblings.length;
      event.preventDefault();
      siblings[index].focus();
      setView(siblings[index].dataset.view, { updateUrl: true, push: true });
    });
  });

  $("#filters-open").addEventListener("click", openFilters);
  $("#filters-close").addEventListener("click", closeFilters);
  elements.inspectorClose.addEventListener("click", clearSelectionAndReturnFocus);
  elements.clearSelection.addEventListener("click", clearSelectionAndReturnFocus);
  elements.focusNode.addEventListener("click", () => {
    renderer.focusNode(state.selectedId);
    if (state.view !== "lagoon") setView("lagoon", { updateUrl: true, push: true });
  });
  elements.showNeighbours.addEventListener("click", () => {
    state.isolateNeighbours = !state.isolateNeighbours;
    elements.showNeighbours.setAttribute("aria-pressed", String(state.isolateNeighbours));
    elements.showNeighbours.textContent = state.isolateNeighbours ? "Show all nodes" : "Show neighbours";
    applyFilters();
  });
  elements.copyNodeLink.addEventListener("click", () => copyShareLink(true));
  $("#share-button").addEventListener("click", () => copyShareLink(true));
  $("#help-button").addEventListener("click", () => elements.help.showModal());
  elements.sort.addEventListener("change", () => { state.sort = elements.sort.value; state.batchSize = 50; renderNodeList(); });
  elements.loadMore.addEventListener("click", () => { state.batchSize += 50; renderNodeList(); });

  document.addEventListener("keydown", (event) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if (event.key === "/" && !typing) { event.preventDefault(); elements.search.focus(); }
    else if (event.key === "?" && !typing) { event.preventDefault(); elements.help.showModal(); }
    else if (event.key === "Escape") {
      if (document.body.classList.contains("filters-open")) closeFilters();
      else if (state.selectedId) clearSelectionAndReturnFocus();
    }
  });

  window.addEventListener("popstate", () => {
    const restored = parseUrlState();
    Object.assign(state, restored, { selectedId: restored.nodeId, batchSize: 50 });
    syncControlsFromState();
    setView(state.view, { updateUrl: false });
    applyFilters();
  });
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("online", () => { renderStatus(); refreshData({ manual: true }); });
  window.addEventListener("offline", () => { clearRefreshTimer(); renderStatus(); });
  window.addEventListener("pagehide", destroy, { once: true });
  visualViewport?.addEventListener("resize", () => renderer.scheduleResize());
}

async function refreshData({ manual }) {
  if (state.destroyed || document.hidden) return;
  clearRefreshTimer();
  state.lastAttemptAt = now();
  if (manual) {
    state.transportState = "retrying";
    renderStatus();
  }
  try {
    const snapshot = normalizeSnapshot(await api.refresh(), now());
    if (document.hidden || state.destroyed) return;
    if (state.fetchedAt > snapshot.generatedAt) throw new Error("Snapshot went backwards");
    if (state.fetchedAt !== snapshot.generatedAt) {
      state.snapshot = state.lastGood = snapshot;
      state.fetchedAt = snapshot.generatedAt;
      state.layout = buildLayout(snapshot.nodes);
      renderer.setData({ ...snapshot, ...state.layout });
    }
    state.failedCapabilities = [];
    state.confirmedEmpty = !snapshot.nodes.length;
    state.transportState = "ready";
    state.retryAttempt = 0;
    state.refreshDueAt = now() + 60_000;
    applyFilters();
    scheduleRefresh(60_000);
    scheduleFreshnessTick();
  } catch (error) {
    if (error?.name === "AbortError" || state.destroyed) return;
    handleRefreshFailure(error?.name === "TimeoutError" ? "Request timed out" : "Public snapshot request failed");
  }
}

function handleRefreshFailure(message) {
  state.failedCapabilities = state.failedCapabilities.length ? state.failedCapabilities : ["snapshot"];
  state.transportState = state.lastGood ? "failed-with-cache" : navigator.onLine ? "error" : "offline";
  if (state.lastGood) state.snapshot = state.lastGood;
  state.retryAttempt = Math.min(4, state.retryAttempt + 1);
  applyFilters();
  const delays = [5_000, 15_000, 30_000, 60_000];
  const delay = delays[state.retryAttempt - 1];
  state.refreshDueAt = now() + delay;
  if (navigator.onLine) scheduleRefresh(delay);
  scheduleFreshnessTick();
  announce(`${message}. ${state.lastGood ? "Last good snapshot retained." : "No snapshot is available."}`);
}

function scheduleRefresh(delay) {
  clearRefreshTimer();
  if (document.hidden || !navigator.onLine || state.destroyed) return;
  state.retryTimer = setTimeout(() => refreshData({ manual: false }), delay);
}

function clearRefreshTimer() {
  clearTimeout(state.retryTimer);
  state.retryTimer = 0;
}

function scheduleFreshnessTick() {
  clearTimeout(state.freshnessTimer);
  if (document.hidden || state.destroyed) return;
  state.freshnessTimer = setTimeout(() => { renderStatus(); scheduleFreshnessTick(); }, 30_000);
}

function onVisibilityChange() {
  renderer.setHidden(document.hidden);
  if (document.hidden) {
    clearRefreshTimer();
    clearTimeout(state.freshnessTimer);
    api.abort("Page hidden");
    return;
  }
  renderStatus();
  if (now() >= state.refreshDueAt) refreshData({ manual: false });
  else scheduleRefresh(Math.max(250, state.refreshDueAt - now()));
  scheduleFreshnessTick();
}

function currentDataState() {
  if (!navigator.onLine) return state.snapshot ? "offline" : "error";
  if (!state.snapshot) return state.transportState === "retrying" ? "retrying" : state.transportState === "loading" ? "loading" : "error";
  const age = state.fetchedAt ? now() - state.fetchedAt : Infinity;
  if (age > 600_000 || state.transportState === "failed-with-cache") return "stale";
  if (state.confirmedEmpty) return "empty";
  if (state.transportState === "retrying") return "retrying";
  return "fresh";
}

function renderStatus() {
  const status = currentDataState();
  const ageSeconds = state.fetchedAt ? Math.max(0, Math.round((now() - state.fetchedAt) / 1000)) : null;
  const ageText = ageSeconds === null ? "not yet fetched" : ageSeconds < 60 ? `${ageSeconds}s ago` : `${Math.round(ageSeconds / 60)}m ago`;
  const failed = state.failedCapabilities.length ? ` Unavailable: ${state.failedCapabilities.join(", ")}.` : "";
  const labels = {
    loading: ["◌", "Loading Lagoon", "Waiting for the latest Beacon snapshot."],
    retrying: ["↻", "Retrying", `Snapshot collected ${ageText}.`],
    fresh: ["✓", "Beacon snapshot", `Collected ${ageText}. Updated every five minutes.`],
    empty: ["○", "Empty Beacon snapshot", `No nodes in the snapshot collected ${ageText}.`],
    stale: ["◷", "Stale snapshot", `Last good snapshot collected ${ageText}.${failed}`],
    offline: ["×", "Browser offline", `Showing the snapshot collected ${ageText}.`],
    error: ["!", "Snapshot unavailable", "No usable Beacon snapshot has been received."],
  };
  const [icon, title, detail] = labels[status];
  elements.banner.className = `data-banner is-${status}`;
  elements.stateIcon.textContent = icon;
  elements.stateTitle.textContent = title;
  elements.stateDetail.textContent = detail;
  elements.retry.hidden = !["partial", "stale", "offline", "error"].includes(status);
  if (title !== state.lastAnnouncement && !["fresh", "loading"].includes(status)) announce(title);
}

function applyFilters({ updateUrl = false, push = false } = {}) {
  if (!state.snapshot) {
    renderStatus();
    renderCanvasState();
    return;
  }
  const currentTime = now();
  const query = state.query.trim().toLocaleLowerCase();
  const roles = new Set(state.roles);
  let visible = state.snapshot.nodes.filter((node) => {
    const status = deriveStatus(node.lastSeen, currentTime);
    node.status = status;
    const ageMinutes = Number.isFinite(node.lastSeen) ? Math.max(0, currentTime - node.lastSeen) / 60_000 : Infinity;
    const withinWindow = ageMinutes <= state.windowMinutes || (status === "unknown" && state.status === "unknown");
    const roleMatch = roles.size === 0 || roles.has(node.role) || (node.observer && roles.has("observer"));
    const statusMatch = state.status === "all" || status === state.status;
    const clusterMatch = !state.cluster || node.cluster === state.cluster;
    const searchMatch = !query || `${node.name} ${node.cluster} ${node.role} ${status}`.toLocaleLowerCase().includes(query);
    return withinWindow && roleMatch && statusMatch && clusterMatch && searchMatch;
  });

  const visibleIds = new Set(visible.map((node) => node.id));
  let links = state.snapshot.links.filter((link) => visibleIds.has(link.sourceId) && visibleIds.has(link.targetId) && link.lastSeen >= currentTime - state.windowMinutes * 60000);
  if (state.evidence === "multiple") links = links.filter((link) => link.weight > 1);
  const focusIds = neighbourIds(state.selectedId);
  if (state.isolateNeighbours && focusIds.size) {
    visible = visible.filter((node) => focusIds.has(node.id));
  }
  const renderedVisibleIds = new Set(visible.map((node) => node.id));
  links = links.filter((link) => renderedVisibleIds.has(link.sourceId) && renderedVisibleIds.has(link.targetId));
  state.visibleNodes = visible;
  state.visibleLinks = links;

  const counts = new Map();
  for (const node of visible) counts.set(node.cluster, (counts.get(node.cluster) || 0) + 1);
  const clusters = (state.layout?.clusters || []).filter((cluster) => counts.has(cluster.id)).map((cluster) => ({ ...cluster, count: counts.get(cluster.id) }));
  renderer.setClusters(clusters);
  renderer.setView({
    visibleIds: renderedVisibleIds,
    visibleLinks: links,
    selectedId: state.selectedId,
    focusIds: state.isolateNeighbours ? focusIds : new Set(),
    linkMode: state.links,
    queryActive: Boolean(query || state.cluster || roles.size || state.status !== "all"),
  });
  if (updateUrl) updateBrowserUrl(urlState(), { push });
  renderAll(clusters);
}

function neighbourIds(publicId) {
  const selected = state.snapshot?.nodeByPublicId.get(publicId);
  if (!selected) return new Set();
  const ids = new Set([selected.id]);
  for (const link of state.snapshot.links) {
    if (link.sourceId === selected.id) ids.add(link.targetId);
    if (link.targetId === selected.id) ids.add(link.sourceId);
  }
  return ids;
}

function renderAll(clusters) {
  document.body.classList.toggle("has-selection", Boolean(state.selectedId && state.snapshot.nodeByPublicId.has(state.selectedId)));
  renderStatus();
  renderCanvasState();
  const counts = Object.fromEntries(["repeater", "companion", "observer", "room", "other"].map((role) => [role, state.visibleNodes.filter((node) => node.role === role || (role === "observer" && node.observer)).length]));
  elements.metricVisible.textContent = `${state.visibleNodes.length} in ${formatWindow(state.windowMinutes)}`;
  elements.metricLinks.textContent = String(state.visibleLinks.length);
  elements.metricNetwork.textContent = `${state.snapshot.stats.activeObservers.toLocaleString()} / ${state.snapshot.stats.windowHours}h`;
  elements.roleSummary.replaceChildren(...Object.entries(counts).map(([role, count]) => {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = role[0].toUpperCase() + role.slice(1);
    const value = document.createElement("b");
    value.textContent = String(count);
    item.append(label, value);
    return item;
  }));
  const topClusters = clusters.slice().sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)).slice(0, 2).map((cluster) => cluster.id);
  elements.canvasSummary.textContent = `Lagoon overview: ${clusters.length} neighbourhoods, ${state.visibleNodes.length} nodes and ${state.visibleLinks.length} links in the last ${formatWindow(state.windowMinutes)}.${topClusters.length ? ` Largest visible: ${topClusters.join(" and ")}.` : ""}`;
  elements.activityVisible.textContent = String(state.visibleNodes.length);
  const { stats, coverage } = state.snapshot;
  elements.activityObserver.textContent = stats.totalPackets.toLocaleString();
  elements.activityNetwork.textContent = elements.metricNetwork.textContent;
  elements.activityGraph.textContent = String(state.visibleLinks.length);
  $("#stats-window").textContent = `Beacon counted network packets and active observers over ${stats.windowHours} hours ending ${new Date(stats.until).toLocaleString()}. Node and link counts follow your filters.`;
  elements.snapshotStrip.textContent = `Sample: ${state.snapshot.nodes.length.toLocaleString()} recent directory entries and ${coverage.sampledRoutes} recorded routes. Lines join consecutive identified hops.`;
  renderNodeList();
  renderInspector(state.hoveredId || state.selectedId, { preview: Boolean(state.hoveredId && state.hoveredId !== state.selectedId) });
  document.title = `Krabs Lagoon — ${state.visibleNodes.length} in ${formatWindow(state.windowMinutes)}`;
}

function renderCanvasState() {
  if (!state.snapshot) {
    elements.canvasState.hidden = false;
    $("strong", elements.canvasState).textContent = currentDataState() === "loading" ? "Loading the Lagoon" : "Public snapshot unavailable";
    $("span", elements.canvasState).textContent = "Use Retry. Failed requests are never displayed as a healthy zero.";
    elements.canvasSummary.textContent = "Lagoon snapshot unavailable. No failed request is reported as a healthy zero.";
    return;
  }
  if (state.confirmedEmpty) {
    elements.canvasState.hidden = false;
    $("strong", elements.canvasState).textContent = "The public snapshot contains no nodes";
    $("span", elements.canvasState).textContent = "This is a successful empty response, not a transport failure.";
  } else if (!state.visibleNodes.length) {
    elements.canvasState.hidden = false;
    $("strong", elements.canvasState).textContent = "No nodes match these filters";
    $("span", elements.canvasState).textContent = "Reset filters or choose a wider activity window.";
  } else {
    elements.canvasState.hidden = true;
  }
}

function sortedVisibleNodes() {
  const items = state.visibleNodes.slice();
  const comparators = {
    seen: (a, b) => (b.lastSeen ?? -Infinity) - (a.lastSeen ?? -Infinity) || a.name.localeCompare(b.name),
    name: (a, b) => a.name.localeCompare(b.name),
    role: (a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name),
    neighbors: (a, b) => b.neighborCount - a.neighborCount || a.name.localeCompare(b.name),
  };
  return items.sort(comparators[state.sort]);
}

function renderNodeList() {
  const sorted = sortedVisibleNodes();
  const shown = sorted.slice(0, state.batchSize);
  elements.nodeList.replaceChildren(...shown.map((node) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.nodeId = node.publicId;
    button.setAttribute("aria-pressed", String(node.publicId === state.selectedId));
    button.setAttribute("aria-label", `${node.name}, ${node.role}, ${node.status}, ${node.cluster}, ${node.neighborCount} neighbours`);
    const copy = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = node.name;
    const metadata = document.createElement("small");
    metadata.textContent = `${node.role} · ${node.status} · ${node.cluster} · ${formatAge(node.lastSeen, now())}`;
    copy.append(name, metadata);
    const count = document.createElement("b");
    count.textContent = `${node.neighborCount} link${node.neighborCount === 1 ? "" : "s"}`;
    button.append(copy, count);
    button.addEventListener("click", () => selectNode(node.publicId, { invoker: button, push: true, focus: false }));
    item.append(button);
    return item;
  }));
  elements.nodeResults.textContent = sorted.length ? `${Math.min(shown.length, sorted.length)} of ${sorted.length} filtered nodes shown.` : "No nodes match the current filters.";
  elements.loadMore.hidden = shown.length >= sorted.length;
}

function renderInspector(publicId, { preview = false } = {}) {
  const node = state.snapshot?.nodeByPublicId.get(publicId);
  if (!node) {
    elements.inspectorTitle.textContent = "Select a node";
    const paragraph = document.createElement("p");
    paragraph.textContent = "Choose a cluster, select a node on the Mesh, or use the precise Nodes list. Hover previews are supplementary; selection works with keyboard and touch.";
    elements.inspectorContent.replaceChildren(paragraph);
    elements.inspectorActions.hidden = true;
    elements.inspectorClose.hidden = true;
    return;
  }
  elements.inspectorTitle.textContent = node.name;
  const intro = document.createElement("p");
  intro.textContent = preview ? "Pointer preview. Select to pin these details." : `${node.role[0].toUpperCase() + node.role.slice(1)} in the current public snapshot.`;
  const details = document.createElement("dl");
  details.className = "inspector-grid";
  const rows = [
    ["Status", node.status], ["Seen", formatAge(node.lastSeen, now())], ["Observer region", node.cluster],
    ["Neighbours", String(node.neighborCount)], ["Observer facet", node.observer ? "Yes" : "No"],
    ["Activity source", "Beacon directory"],
  ];
  for (const [term, value] of rows) {
    const dt = document.createElement("dt"); dt.textContent = term;
    const dd = document.createElement("dd"); dd.textContent = value;
    details.append(dt, dd);
  }
  if (Number.isFinite(node.lastSeen)) {
    const dt = document.createElement("dt"); dt.textContent = "Exact time";
    const dd = document.createElement("dd");
    const time = document.createElement("time"); time.dateTime = new Date(node.lastSeen).toISOString(); time.textContent = new Date(node.lastSeen).toLocaleString();
    dd.append(time); details.append(dt, dd);
  }
  const evidence = document.createElement("p");
  evidence.textContent = node.neighborCount ? "Links come from resolved adjacent hops in the route sample; signal strength is not reported." : "No resolved adjacent hops for this node in the sampled routes.";
  elements.inspectorContent.replaceChildren(intro, details, evidence);
  elements.inspectorActions.hidden = preview;
  elements.inspectorClose.hidden = preview || !state.selectedId;
}

function selectNode(publicId, { invoker = null, push = false, focus = true } = {}) {
  if (publicId && !state.snapshot?.nodeByPublicId.has(publicId)) return;
  state.selectedId = publicId;
  state.nodeId = publicId;
  state.isolateNeighbours = false;
  elements.showNeighbours.setAttribute("aria-pressed", "false");
  elements.showNeighbours.textContent = "Show neighbours";
  state.selectionInvoker = invoker || state.selectionInvoker;
  document.body.classList.toggle("has-selection", Boolean(publicId));
  updateBrowserUrl(urlState(), { push });
  applyFilters();
  if (publicId) {
    const node = state.snapshot.nodeByPublicId.get(publicId);
    renderer.focusNode(publicId);
    announce(`${node.name} selected`);
    if (focus && innerWidth < 1100) elements.inspectorClose.focus();
  }
}

function clearSelectionAndReturnFocus() {
  const returnTarget = state.selectionInvoker;
  const returnNodeId = returnTarget?.dataset?.nodeId || "";
  state.selectedId = "";
  state.nodeId = "";
  state.isolateNeighbours = false;
  document.body.classList.remove("has-selection");
  updateBrowserUrl(urlState());
  applyFilters();
  announce("Node selection cleared");
  if (returnTarget?.isConnected) returnTarget.focus();
  else if (returnNodeId && document.querySelector(`[data-node-id="${returnNodeId}"]`)) document.querySelector(`[data-node-id="${returnNodeId}"]`).focus();
  else $("#lagoon-canvas").focus();
}

function showChoices(nodes) {
  elements.choiceList.replaceChildren(...nodes.map((node) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary-button";
    button.textContent = `${node.name} — ${node.role}, ${node.cluster}`;
    button.addEventListener("click", () => { elements.choice.close(); selectNode(node.publicId, { push: true }); });
    return button;
  }));
  elements.choice.showModal();
}

function setView(view, { updateUrl = false, push = false } = {}) {
  state.view = ["lagoon", "nodes", "activity", "about"].includes(view) ? view : "lagoon";
  $$('[role="tab"][data-view]').forEach((tab) => {
    const selected = tab.dataset.view === state.view;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  $$('[data-view-panel]').forEach((panel) => { panel.hidden = panel.dataset.viewPanel !== state.view; });
  if (state.view === "lagoon") renderer.scheduleResize();
  if (updateUrl) updateBrowserUrl(urlState(), { push });
}

function openFilters() {
  document.body.classList.add("filters-open");
  $("#filters-open").setAttribute("aria-expanded", "true");
  elements.search.focus();
}

function closeFilters() {
  document.body.classList.remove("filters-open");
  $("#filters-open").setAttribute("aria-expanded", "false");
  $("#filters-open").focus();
}

function urlState() {
  return {
    view: state.view,
    windowMinutes: state.windowMinutes,
    roles: state.roles,
    status: state.status,
    links: state.links,
    evidence: state.evidence,
    cluster: state.cluster,
    nodeId: state.selectedId,
    query: state.query,
  };
}

async function copyShareLink(includeSearch) {
  const query = serializeUrlState(urlState(), { includeSearch });
  const url = `${location.origin}${location.pathname}${query}`;
  try {
    await navigator.clipboard.writeText(url);
    announce("Lagoon link copied");
  } catch {
    elements.shareUrl.value = url;
    elements.share.showModal();
    elements.shareUrl.select();
    announce("Clipboard unavailable; share link is ready to copy");
  }
}

function announce(message) {
  if (!message || message === state.lastAnnouncement) return;
  state.lastAnnouncement = message;
  elements.live.textContent = "";
  requestAnimationFrame(() => { elements.live.textContent = message; });
}

function destroy() {
  state.destroyed = true;
  clearRefreshTimer();
  clearTimeout(state.freshnessTimer);
  api.destroy();
  renderer.destroy();
  state.snapshot = null;
  state.lastGood = null;
}

globalThis.__lagoonLifecycle = Object.freeze({
  refresh: () => refreshData({ manual: true }),
  getState: () => ({ dataState: currentDataState(), view: state.view, visible: state.visibleNodes.length, failedCapabilities: state.failedCapabilities.slice() }),
  destroy,
});
