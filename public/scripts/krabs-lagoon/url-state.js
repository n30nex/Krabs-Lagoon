const WINDOWS = new Set([15, 60, 360, 1440, 4320]);
const VIEWS = new Set(["lagoon", "nodes", "activity", "about"]);
const ROLES = new Set(["repeater", "companion", "observer", "room", "other"]);
const STATUSES = new Set(["all", "active", "recent", "quiet", "unknown"]);
const LINK_MODES = new Set(["off", "focus", "all"]);
const EVIDENCE = new Set(["all", "multiple"]);

const capUnicode = (value, limit = 64) => [...String(value || "")].slice(0, limit).join("");

export const DEFAULT_URL_STATE = Object.freeze({
  view: "lagoon",
  windowMinutes: 60,
  roles: [],
  status: "all",
  links: "all",
  evidence: "all",
  cluster: "",
  nodeId: "",
  query: "",
});

export function parseUrlState(search = globalThis.location?.search || "") {
  const params = new URLSearchParams(search);
  const windowMinutes = Number(params.get("window"));
  const roles = [...new Set(params.getAll("role").filter((role) => ROLES.has(role)))].sort();
  const nodeId = params.get("node") || "";
  return {
    view: VIEWS.has(params.get("view")) ? params.get("view") : DEFAULT_URL_STATE.view,
    windowMinutes: WINDOWS.has(windowMinutes) ? windowMinutes : DEFAULT_URL_STATE.windowMinutes,
    roles,
    status: STATUSES.has(params.get("status")) ? params.get("status") : DEFAULT_URL_STATE.status,
    links: LINK_MODES.has(params.get("links")) ? params.get("links") : DEFAULT_URL_STATE.links,
    evidence: EVIDENCE.has(params.get("evidence")) ? params.get("evidence") : DEFAULT_URL_STATE.evidence,
    cluster: /^[A-Z][A-Z0-9-]{1,15}$/.test(params.get("cluster") || "") ? params.get("cluster") : "",
    nodeId: /^h_[a-f0-9]{16}$/.test(nodeId) ? nodeId : "",
    query: capUnicode(params.get("q")),
  };
}

export function serializeUrlState(state, { includeSearch = false } = {}) {
  const params = new URLSearchParams();
  params.set("v", "1");
  if (state.view && state.view !== DEFAULT_URL_STATE.view) params.set("view", state.view);
  if (state.windowMinutes !== DEFAULT_URL_STATE.windowMinutes) params.set("window", String(state.windowMinutes));
  for (const role of [...(state.roles || [])].filter((item) => ROLES.has(item)).sort()) params.append("role", role);
  if (state.status && state.status !== "all") params.set("status", state.status);
  if (state.links && state.links !== "all") params.set("links", state.links);
  if (state.evidence && state.evidence !== "all") params.set("evidence", state.evidence);
  if (/^[A-Z][A-Z0-9-]{1,15}$/.test(state.cluster || "")) params.set("cluster", state.cluster);
  if (/^h_[a-f0-9]{16}$/.test(state.nodeId || "")) params.set("node", state.nodeId);
  if (includeSearch && state.query) params.set("q", capUnicode(state.query));
  return `?${params.toString()}`;
}

export function updateBrowserUrl(state, { push = false, includeSearch = false } = {}) {
  if (!globalThis.history || !globalThis.location) return;
  const query = serializeUrlState(state, { includeSearch });
  const url = `${location.pathname}${query}${location.hash}`;
  history[push ? "pushState" : "replaceState"]({ lagoon: true }, "", url);
}
