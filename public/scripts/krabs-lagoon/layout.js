const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export const WORLD_BOUNDS = Object.freeze({ x: 0, y: 0, width: 1200, height: 800 });

export function stableHash(value) {
  let hash = 2166136261;
  for (const character of String(value || "lagoon")) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function buildLayout(nodes, options = {}) {
  const prior = options.prior instanceof Map ? options.prior : new Map();
  const groups = new Map();
  for (const node of nodes) {
    const cluster = node.cluster || "Mesh";
    if (!groups.has(cluster)) groups.set(cluster, []);
    groups.get(cluster).push(node);
  }

  const names = [...groups.keys()].sort((a, b) => a.localeCompare(b));
  const clusters = [];
  const positions = new Map();
  const centreX = WORLD_BOUNDS.width / 2;
  const centreY = WORLD_BOUNDS.height / 2;

  names.forEach((name, clusterIndex) => {
    const members = groups.get(name).slice().sort((a, b) => a.id.localeCompare(b.id));
    const angle = clusterIndex * GOLDEN_ANGLE - Math.PI / 2;
    const normalizedRadius = names.length <= 1 ? 0 : Math.min(1, Math.sqrt((clusterIndex + 0.5) / names.length));
    const centre = {
      x: centreX + Math.cos(angle) * normalizedRadius * 470,
      y: centreY + Math.sin(angle) * normalizedRadius * 285,
    };
    const clusterRadius = Math.max(42, Math.min(132, 36 + Math.sqrt(members.length) * 9));
    const cluster = { id: name, name, count: members.length, x: centre.x, y: centre.y, radius: clusterRadius };
    clusters.push(cluster);

    members.forEach((node, index) => {
      if (prior.has(node.id)) {
        positions.set(node.id, { ...prior.get(node.id) });
        return;
      }
      const seed = stableHash(node.id);
      const localAngle = index * GOLDEN_ANGLE + (seed % 628) / 100;
      const localRadius = members.length === 1 ? 0 : Math.min(clusterRadius * 0.82, 13 + Math.sqrt(index) * 10 + seed % 9);
      positions.set(node.id, {
        x: Math.max(24, Math.min(WORLD_BOUNDS.width - 24, centre.x + Math.cos(localAngle) * localRadius)),
        y: Math.max(28, Math.min(WORLD_BOUNDS.height - 24, centre.y + Math.sin(localAngle) * localRadius * 0.68)),
      });
    });
  });

  return { positions, clusters, bounds: WORLD_BOUNDS };
}
