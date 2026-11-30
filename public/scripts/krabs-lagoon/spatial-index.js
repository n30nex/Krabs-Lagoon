export class SpatialGrid {
  constructor(cellSize = 72) {
    this.cellSize = cellSize;
    this.cells = new Map();
  }

  key(x, y) {
    return `${Math.floor(x / this.cellSize)}:${Math.floor(y / this.cellSize)}`;
  }

  rebuild(items) {
    this.cells.clear();
    for (const item of items) {
      if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
      const key = this.key(item.x, item.y);
      if (!this.cells.has(key)) this.cells.set(key, []);
      this.cells.get(key).push(item);
    }
  }

  queryRect(left, top, right, bottom) {
    const results = [];
    const seen = new Set();
    const minX = Math.floor(left / this.cellSize);
    const maxX = Math.floor(right / this.cellSize);
    const minY = Math.floor(top / this.cellSize);
    const maxY = Math.floor(bottom / this.cellSize);
    for (let x = minX; x <= maxX; x += 1) {
      for (let y = minY; y <= maxY; y += 1) {
        for (const item of this.cells.get(`${x}:${y}`) || []) {
          if (seen.has(item.id) || item.x < left || item.x > right || item.y < top || item.y > bottom) continue;
          seen.add(item.id);
          results.push(item);
        }
      }
    }
    return results;
  }

  queryCircle(x, y, radius) {
    const radiusSquared = radius * radius;
    return this.queryRect(x - radius, y - radius, x + radius, y + radius)
      .map((item) => ({ item, distanceSquared: (item.x - x) ** 2 + (item.y - y) ** 2 }))
      .filter((candidate) => candidate.distanceSquared <= radiusSquared)
      .sort((a, b) => a.distanceSquared - b.distanceSquared || b.item.y - a.item.y || a.item.id.localeCompare(b.item.id));
  }
}
