export function deriveStatus(lastSeen, now = Date.now()) {
  if (!Number.isFinite(lastSeen)) return "unknown";
  const minutes = Math.max(0, now - lastSeen) / 60000;
  return minutes <= 15 ? "active" : minutes <= 60 ? "recent" : "quiet";
}

export function normalizeSnapshot(s, now = Date.now()) {
  if (s?.schema !== 2 || !Number.isFinite(s.generatedAt) || s.generatedAt <= 0 || s.generatedAt > now + 60000 ||
      !Array.isArray(s.nodes) || !Array.isArray(s.links) || !Number.isInteger(s.stats?.activeObservers) ||
      !Number.isInteger(s.stats?.totalPackets) || !(s.stats.windowHours > 0)) throw new Error("Invalid snapshot");
  const nodeByPublicId = new Map();
  const nodes = s.nodes.map(n => {
    if (!/^h_[a-f0-9]{16}$/.test(n.id) || nodeByPublicId.has(n.id) || typeof n.name !== "string") throw new Error("Invalid node");
    const node = { ...n, publicId: n.id, neighborCount: 0, status: deriveStatus(n.lastSeen, now) };
    nodeByPublicId.set(n.id, node);
    return node;
  });
  const links = s.links.map(e => {
    const a = nodeByPublicId.get(e.from), b = nodeByPublicId.get(e.to);
    if (!a || !b || a === b || !(e.routes >= 1) || !Number.isFinite(e.lastSeen)) throw new Error("Invalid route link");
    a.neighborCount++; b.neighborCount++;
    return { sourceId: a.id, targetId: b.id, id: a.id + ">" + b.id, lastSeen: e.lastSeen, weight: e.routes };
  });
  return { nodes, links, nodeByPublicId, stats: s.stats, coverage: s.coverage, generatedAt: s.generatedAt };
}

export function formatAge(timestamp, now = Date.now()) {
  if (!Number.isFinite(timestamp)) return "Unknown";
  const minutes = Math.max(0, Math.round((now - timestamp) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return minutes + "m ago";
  if (minutes < 1440) return Math.round(minutes / 60) + "h ago";
  return Math.round(minutes / 1440) + "d ago";
}

export function formatWindow(minutes) {
  return minutes < 60 ? minutes + "m" : minutes < 1440 ? minutes / 60 + "h" : minutes / 1440 + "d";
}
