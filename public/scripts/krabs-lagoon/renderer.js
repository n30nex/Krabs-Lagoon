import { SpatialGrid } from "./spatial-index.js";
import { WORLD_BOUNDS } from "./layout.js";
import { loadRuntimeAssets } from "./assets.js";

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const ROLE_COLOURS = { repeater: "#ff6d5d", companion: "#ffd56a", observer: "#8df3e8", room: "#62d39b", other: "#b9d8d1" };

function layerCanvas() {
  return typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
}

export class LagoonRenderer {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
    this.backdropLayer = layerCanvas();
    this.topologyLayer = layerCanvas();
    this.callbacks = callbacks;
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.fitScale = 1;
    this.camera = { x: WORLD_BOUNDS.width / 2, y: WORLD_BOUNDS.height / 2, zoom: 1 };
    this.nodes = [];
    this.links = [];
    this.clusters = [];
    this.nodeByPublicId = new Map();
    this.nodeById = new Map();
    this.visibleIds = new Set();
    this.visibleLinks = [];
    this.selectedId = "";
    this.hoveredId = "";
    this.focusIds = new Set();
    this.linkMode = "all";
    this.queryActive = false;
    this.paused = false;
    this.hidden = document.hidden;
    this.grid = new SpatialGrid(72);
    this.renderedIds = new Set();
    this.abortAssets = new AbortController();
    this.assets = { backdrop: null, atlas: null, atlasMeta: null, failed: [] };
    this.dirty = { backdrop: true, topology: true, fx: true };
    this.frame = 0;
    this.pointerFrame = 0;
    this.resizeFrame = 0;
    this.pointers = new Map();
    this.drag = null;
    this.pinch = null;
    this.stats = { frameCount: 0, topologyBuilds: 0, backdropBuilds: 0, maxBackingPixels: 0, lastDrawnNodes: 0, lastDrawnLinks: 0, lastLod: 0 };
    this.installInteractions();
    this.resizeObserver = new ResizeObserver(() => this.scheduleResize());
    this.resizeObserver.observe(canvas.parentElement);
    this.resize();
  }

  async loadAssets() {
    const target = Math.ceil(this.width * this.dpr);
    this.assets = await loadRuntimeAssets(target, this.abortAssets.signal);
    this.canvas.dataset.assetsLoaded = String((this.assets.backdrop ? 1 : 0) + (this.assets.atlas ? 1 : 0));
    this.canvas.dataset.assetsCritical = String(Boolean(this.assets.backdrop));
    this.invalidate("backdrop");
    this.invalidate("topology");
    this.callbacks.onAssets?.(this.assets);
  }

  setData({ nodes, links, clusters, positions }) {
    this.nodes = nodes.map((node) => ({ ...node, ...(positions.get(node.id) || { x: 600, y: 400 }) }));
    this.nodes.sort((a, b) => a.y - b.y || a.id.localeCompare(b.id));
    this.links = links;
    this.clusters = clusters;
    this.nodeByPublicId = new Map(this.nodes.map((node) => [node.publicId, node]));
    this.nodeById = new Map(this.nodes.map((node) => [node.id, node]));
    this.grid.rebuild(this.nodes);
    this.invalidate("topology");
  }

  setView({ visibleIds, visibleLinks, selectedId = "", focusIds = new Set(), linkMode = "all", queryActive = false }) {
    this.visibleIds = visibleIds;
    this.visibleLinks = visibleLinks;
    this.selectedId = selectedId;
    this.focusIds = focusIds;
    this.linkMode = linkMode;
    this.queryActive = queryActive;
    this.invalidate("topology");
    this.invalidate("fx");
  }

  setClusters(clusters) {
    this.clusters = clusters;
    this.invalidate("topology");
  }

  setPaused(paused) {
    this.paused = paused;
    if (paused && this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.drawNow();
  }

  setHidden(hidden) {
    this.hidden = hidden;
    if (hidden && this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (!hidden) this.invalidate("fx");
  }

  scheduleResize() {
    if (this.resizeFrame) return;
    this.resizeFrame = requestAnimationFrame(() => {
      this.resizeFrame = 0;
      this.resize();
    });
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const coarse = matchMedia("(pointer: coarse)").matches || width < 768;
    const budget = coarse ? 3_000_000 : 6_000_000;
    const budgetDpr = Math.sqrt(budget / Math.max(1, width * height));
    const cap = coarse || (navigator.deviceMemory && navigator.deviceMemory <= 4) ? 1.5 : 2;
    const dpr = clamp(Math.min(devicePixelRatio || 1, budgetDpr, cap), 1, 2);
    if (width === this.width && height === this.height && Math.abs(dpr - this.dpr) < 0.01) return;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.fitScale = Math.min(width / WORLD_BOUNDS.width, height / WORLD_BOUNDS.height) * 0.96;
    const backingWidth = Math.max(1, Math.round(width * dpr));
    const backingHeight = Math.max(1, Math.round(height * dpr));
    for (const layer of [this.canvas, this.backdropLayer, this.topologyLayer]) {
      layer.width = backingWidth;
      layer.height = backingHeight;
    }
    this.stats.maxBackingPixels = Math.max(this.stats.maxBackingPixels, backingWidth * backingHeight);
    this.canvas.dataset.dpr = dpr.toFixed(2);
    this.canvas.dataset.backingPixels = String(backingWidth * backingHeight);
    this.dirty.backdrop = true;
    this.dirty.topology = true;
    this.invalidate("fx");
  }

  invalidate(layer) {
    this.dirty[layer] = true;
    if (!this.hidden && !this.frame) this.frame = requestAnimationFrame(() => this.drawNow());
  }

  drawNow() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.hidden) return;
    if (this.dirty.backdrop) this.rebuildBackdrop();
    if (this.dirty.topology) this.rebuildTopology();
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.backdropLayer, 0, 0);
    ctx.drawImage(this.topologyLayer, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawSelection(ctx);
    this.dirty.fx = false;
    this.stats.frameCount += 1;
    this.publishDiagnostics();
  }

  rebuildBackdrop() {
    const ctx = this.backdropLayer.getContext("2d", { alpha: false });
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.fillStyle = "#06383d";
    ctx.fillRect(0, 0, this.width, this.height);
    if (this.assets.backdrop) {
      const image = this.assets.backdrop;
      const scale = Math.max(this.width / image.naturalWidth, this.height / image.naturalHeight);
      const width = image.naturalWidth * scale;
      const height = image.naturalHeight * scale;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, (this.width - width) / 2, (this.height - height) * 0.42, width, height);
    } else {
      const gradient = ctx.createRadialGradient(this.width / 2, this.height / 2, 20, this.width / 2, this.height / 2, this.width * 0.6);
      gradient.addColorStop(0, "#0b8b8f");
      gradient.addColorStop(1, "#03262a");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, this.width, this.height);
    }
    ctx.fillStyle = "rgba(3,22,25,.38)";
    ctx.fillRect(0, 0, this.width, this.height);
    const quiet = ctx.createRadialGradient(this.width / 2, this.height / 2, 20, this.width / 2, this.height / 2, Math.max(this.width, this.height) * 0.62);
    quiet.addColorStop(0, "rgba(4,32,34,.12)");
    quiet.addColorStop(1, "rgba(3,18,24,.58)");
    ctx.fillStyle = quiet;
    ctx.fillRect(0, 0, this.width, this.height);
    this.dirty.backdrop = false;
    this.stats.backdropBuilds += 1;
  }

  worldToScreen(x, y) {
    const scale = this.fitScale * this.camera.zoom;
    return { x: (x - this.camera.x) * scale + this.width / 2, y: (y - this.camera.y) * scale + this.height / 2 };
  }

  screenToWorld(x, y) {
    const scale = this.fitScale * this.camera.zoom;
    return { x: (x - this.width / 2) / scale + this.camera.x, y: (y - this.height / 2) / scale + this.camera.y };
  }

  visibleWorldRect(overscan = 70) {
    const topLeft = this.screenToWorld(-overscan, -overscan);
    const bottomRight = this.screenToWorld(this.width + overscan, this.height + overscan);
    return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
  }

  rebuildTopology() {
    const ctx = this.topologyLayer.getContext("2d", { alpha: true });
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const mobile = this.width < 768 || matchMedia("(pointer: coarse)").matches;
    const overview = (mobile && this.camera.zoom < 1.35 && !this.queryActive && !this.selectedId) || (this.visibleIds.size > 800 && this.camera.zoom < 1.25);
    this.stats.lastLod = overview ? 0 : this.camera.zoom > 1.6 || this.selectedId ? 2 : 1;
    this.drawClusters(ctx, overview);
    if (overview) {
      this.drawClusterLinks(ctx);
      this.renderedIds.clear();
      this.stats.lastDrawnNodes = 0;
    } else {
      const rect = this.visibleWorldRect();
      let candidates = this.grid.queryRect(rect.left, rect.top, rect.right, rect.bottom).filter((node) => this.visibleIds.has(node.id));
      const cap = mobile ? (this.stats.lastLod === 2 ? 250 : 80) : (this.stats.lastLod === 2 ? 800 : 220);
      candidates.sort((a, b) => Number(b.publicId === this.selectedId) - Number(a.publicId === this.selectedId) || b.neighborCount - a.neighborCount || a.id.localeCompare(b.id));
      const selected = this.nodeByPublicId.get(this.selectedId);
      candidates = candidates.slice(0, cap);
      if (selected && this.visibleIds.has(selected.id) && !candidates.some((node) => node.id === selected.id)) candidates.push(selected);
      this.renderedIds = new Set(candidates.map((node) => node.id));
      this.drawNodeLinks(ctx);
      candidates.sort((a, b) => a.y - b.y || a.id.localeCompare(b.id));
      for (const node of candidates) this.drawNode(ctx, node);
      this.stats.lastDrawnNodes = candidates.length;
    }
    this.dirty.topology = false;
    this.stats.topologyBuilds += 1;
  }

  drawClusters(ctx, overview) {
    const compact = this.width < 768;
    const labelBoxes = [];
    const clusters = this.clusters.slice().sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
    for (const cluster of clusters) {
      const point = this.worldToScreen(cluster.x, cluster.y);
      if (point.x < -150 || point.y < -150 || point.x > this.width + 150 || point.y > this.height + 150) continue;
      const size = overview
        ? compact ? clamp(44 + Math.sqrt(cluster.count) * 2.3, 50, 76) : clamp(80 + Math.sqrt(cluster.count) * 5, 92, 152)
        : clamp(58 + Math.sqrt(cluster.count) * 2, 62, 104);
      ctx.globalAlpha = overview ? 0.94 : 0.36;
      if (!this.drawSprite(ctx, cluster.count > 30 ? "clusterLarge" : cluster.count > 10 ? "clusterMedium" : "clusterSmall", point.x - size / 2, point.y - size / 2, size, size)) {
        ctx.fillStyle = "rgba(11,139,143,.72)";
        ctx.beginPath();
        ctx.ellipse(point.x, point.y, size / 2, size / 3, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      const labelWidth = compact ? 58 : 68;
      const labelHeight = compact ? 24 : 28;
      const labelBox = { left: point.x - labelWidth / 2, top: point.y + size * 0.27, right: point.x + labelWidth / 2, bottom: point.y + size * 0.27 + labelHeight };
      const overlaps = labelBoxes.some((box) => !(labelBox.right + 3 < box.left || labelBox.left - 3 > box.right || labelBox.bottom + 3 < box.top || labelBox.top - 3 > box.bottom));
      if (overlaps) continue;
      labelBoxes.push(labelBox);
      ctx.fillStyle = "rgba(4,24,26,.94)";
      ctx.strokeStyle = "rgba(255,213,106,.72)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(labelBox.left, labelBox.top, labelWidth, labelHeight, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f7fff8";
      ctx.font = `700 ${compact ? 10 : 12}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`${cluster.name} · ${cluster.count}`, point.x, labelBox.top + labelHeight / 2, labelWidth - 6);
    }
  }

  drawClusterLinks(ctx) {
    if (this.linkMode === "off") { this.stats.lastDrawnLinks = 0; return; }
    const clusterByNode = new Map(this.nodes.map((node) => [node.id, node.cluster]));
    const clusterMap = new Map(this.clusters.map((cluster) => [cluster.id, cluster]));
    const corridors = new Map();
    for (const link of this.visibleLinks) {
      const a = clusterByNode.get(link.sourceId);
      const b = clusterByNode.get(link.targetId);
      if (!a || !b || a === b) continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      corridors.set(key, (corridors.get(key) || 0) + link.weight);
    }
    const cap = this.width < 768 ? 60 : 120;
    const entries = [...corridors.entries()].sort((a, b) => b[1] - a[1]).slice(0, cap);
    ctx.lineCap = "round";
    for (const [key, weight] of entries) {
      const [aName, bName] = key.split("|");
      const a = clusterMap.get(aName);
      const b = clusterMap.get(bName);
      if (!a || !b) continue;
      const start = this.worldToScreen(a.x, a.y);
      const end = this.worldToScreen(b.x, b.y);
      ctx.strokeStyle = "rgba(141,243,232,.28)";
      ctx.lineWidth = clamp(Math.sqrt(weight) * 0.35, 1, 4);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    }
    this.stats.lastDrawnLinks = entries.length;
  }

  drawNodeLinks(ctx) {
    if (this.linkMode === "off") { this.stats.lastDrawnLinks = 0; return; }
    const selected = this.nodeByPublicId.get(this.selectedId);
    const cap = this.width < 768 ? 400 : 1200;
    let links = this.visibleLinks.filter((link) => this.renderedIds.has(link.sourceId) && this.renderedIds.has(link.targetId));
    if (this.linkMode === "focus") links = selected ? links.filter((link) => link.sourceId === selected.id || link.targetId === selected.id) : [];
    links = links.slice(0, cap);
    ctx.lineCap = "round";
    for (const link of links) {
      const a = this.nodeById.get(link.sourceId);
      const b = this.nodeById.get(link.targetId);
      if (!a || !b) continue;
      const start = this.worldToScreen(a.x, a.y);
      const end = this.worldToScreen(b.x, b.y);
      const selectedLink = selected && (link.sourceId === selected.id || link.targetId === selected.id);
      ctx.strokeStyle = selectedLink ? "rgba(255,109,93,.92)" : (link.weight > 1 ? "rgba(101,224,207,.8)" : "rgba(158,202,203,.55)");
      ctx.lineWidth = selectedLink ? 2.5 : clamp(Math.sqrt(link.weight) * 0.42, 0.8, 2.1);
      ctx.setLineDash(link.weight > 1 ? [] : [5, 4]);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    this.stats.lastDrawnLinks = links.length;
  }

  drawNode(ctx, node) {
    const point = this.worldToScreen(node.x, node.y);
    const size = node.publicId === this.selectedId ? 58 : node.role === "repeater" ? 48 : 44;
    const dimmed = this.focusIds.size && !this.focusIds.has(node.id);
    ctx.globalAlpha = dimmed ? 0.14 : 0.98;
    const key = node.role === "repeater" ? "nodeRepeater" : node.role === "observer" ? "nodeObserver" : node.role === "room" ? "nodeRoom" : node.role === "companion" ? "nodeCompanion" : "nodeOther";
    if (!this.drawSprite(ctx, key, point.x - size / 2, point.y - size * 0.82, size, size)) {
      ctx.fillStyle = ROLE_COLOURS[node.role] || ROLE_COLOURS.other;
      ctx.strokeStyle = "#071218";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(point.x, point.y, size * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawSelection(ctx) {
    const node = this.nodeByPublicId.get(this.hoveredId) || this.nodeByPublicId.get(this.selectedId);
    if (!node || !this.visibleIds.has(node.id)) return;
    const point = this.worldToScreen(node.x, node.y);
    ctx.strokeStyle = node.publicId === this.selectedId ? "#ff6d5d" : "#ffd56a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(point.x, point.y - 6, 28, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawSprite(ctx, name, x, y, width, height) {
    const sprite = this.assets.atlasMeta?.sprites?.[name];
    if (!sprite || !this.assets.atlas) return false;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.assets.atlas, sprite.x, sprite.y, sprite.width, sprite.height, Math.round(x), Math.round(y), Math.round(width), Math.round(height));
    return true;
  }

  hitTest(screenX, screenY, radius = 30) {
    const world = this.screenToWorld(screenX, screenY);
    const worldRadius = radius / (this.fitScale * this.camera.zoom);
    return this.grid.queryCircle(world.x, world.y, worldRadius).filter(({ item }) => this.visibleIds.has(item.id) && (this.renderedIds.has(item.id) || this.stats.lastLod === 0)).slice(0, 4);
  }

  installInteractions() {
    const canvas = this.canvas;
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      this.zoomAt(event.clientX - rect.left, event.clientY - rect.top, Math.exp(-event.deltaY * 0.0012));
    }, { passive: false });
    canvas.addEventListener("pointerdown", (event) => {
      canvas.setPointerCapture(event.pointerId);
      const point = this.localPointer(event);
      this.pointers.set(event.pointerId, point);
      if (this.pointers.size === 1) this.drag = { start: point, camera: { ...this.camera }, moved: false };
      if (this.pointers.size === 2) this.startPinch();
    });
    canvas.addEventListener("pointermove", (event) => {
      const point = this.localPointer(event);
      if (this.pointers.has(event.pointerId)) this.pointers.set(event.pointerId, point);
      if (this.pointers.size === 2) {
        this.updatePinch();
      } else if (this.drag && this.pointers.size === 1) {
        const dx = point.x - this.drag.start.x;
        const dy = point.y - this.drag.start.y;
        if (Math.hypot(dx, dy) > 5) this.drag.moved = true;
        if (this.drag.moved) {
          const scale = this.fitScale * this.camera.zoom;
          this.camera.x = this.drag.camera.x - dx / scale;
          this.camera.y = this.drag.camera.y - dy / scale;
          this.clampCamera();
          this.invalidate("topology");
        }
      } else if (event.pointerType === "mouse") {
        this.pendingHover = point;
        if (!this.pointerFrame) this.pointerFrame = requestAnimationFrame(() => {
          this.pointerFrame = 0;
          const candidate = this.hitTest(this.pendingHover.x, this.pendingHover.y, 28)[0]?.item;
          const next = candidate?.publicId || "";
          if (next !== this.hoveredId) {
            this.hoveredId = next;
            this.invalidate("fx");
            this.callbacks.onHover?.(next);
          }
        });
      }
    });
    const pointerEnd = (event) => {
      const point = this.localPointer(event);
      const wasTap = this.drag && !this.drag.moved && this.pointers.size === 1;
      if (wasTap) {
        if (this.stats.lastLod === 0) {
          const cluster = this.clusters
            .map((item) => ({ item, point: this.worldToScreen(item.x, item.y) }))
            .map((candidate) => ({ ...candidate, distance: Math.hypot(candidate.point.x - point.x, candidate.point.y - point.y) }))
            .filter((candidate) => candidate.distance <= 72)
            .sort((a, b) => a.distance - b.distance || a.item.id.localeCompare(b.item.id))[0]?.item;
          if (cluster) this.callbacks.onCluster?.(cluster.id, canvas);
        } else {
          const candidates = this.hitTest(point.x, point.y, event.pointerType === "touch" ? 44 : 30);
          if (candidates.length > 3) this.callbacks.onDisambiguate?.(candidates.map(({ item }) => item));
          else this.callbacks.onSelect?.(candidates[0]?.item?.publicId || "", canvas);
        }
      }
      this.pointers.delete(event.pointerId);
      this.drag = null;
      this.pinch = null;
      if (this.pointers.size === 1) {
        const remaining = [...this.pointers.values()][0];
        this.drag = { start: remaining, camera: { ...this.camera }, moved: true };
      }
    };
    canvas.addEventListener("pointerup", pointerEnd);
    canvas.addEventListener("pointercancel", pointerEnd);
    canvas.addEventListener("pointerleave", () => {
      if (!this.pointers.size && this.hoveredId) {
        this.hoveredId = "";
        this.invalidate("fx");
        this.callbacks.onHover?.("");
      }
    });
    canvas.addEventListener("keydown", (event) => {
      const step = event.shiftKey ? 0.25 : 0.1;
      if (["+", "="].includes(event.key)) { event.preventDefault(); this.zoomAt(this.width / 2, this.height / 2, 1.2); }
      else if (event.key === "-") { event.preventDefault(); this.zoomAt(this.width / 2, this.height / 2, 1 / 1.2); }
      else if (event.key === "0") { event.preventDefault(); this.fit(); }
      else if (event.key.startsWith("Arrow")) {
        event.preventDefault();
        const amountX = WORLD_BOUNDS.width * step / this.camera.zoom;
        const amountY = WORLD_BOUNDS.height * step / this.camera.zoom;
        if (event.key === "ArrowLeft") this.camera.x -= amountX;
        if (event.key === "ArrowRight") this.camera.x += amountX;
        if (event.key === "ArrowUp") this.camera.y -= amountY;
        if (event.key === "ArrowDown") this.camera.y += amountY;
        this.clampCamera();
        this.invalidate("topology");
      }
    });
  }

  localPointer(event) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  startPinch() {
    const [a, b] = [...this.pointers.values()];
    this.pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.camera.zoom, midpoint: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    this.drag = null;
  }

  updatePinch() {
    if (!this.pinch) return;
    const [a, b] = [...this.pointers.values()];
    const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    const target = clamp(this.pinch.zoom * distance / this.pinch.distance, 0.6, 4);
    this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, target / this.camera.zoom);
  }

  zoomAt(screenX, screenY, factor) {
    const before = this.screenToWorld(screenX, screenY);
    this.camera.zoom = clamp(this.camera.zoom * factor, 0.6, 4);
    const after = this.screenToWorld(screenX, screenY);
    this.camera.x += before.x - after.x;
    this.camera.y += before.y - after.y;
    this.clampCamera();
    this.invalidate("topology");
    this.callbacks.onCamera?.({ ...this.camera });
  }

  clampCamera() {
    const marginX = WORLD_BOUNDS.width * 0.8;
    const marginY = WORLD_BOUNDS.height * 0.8;
    this.camera.x = clamp(this.camera.x, WORLD_BOUNDS.x - marginX, WORLD_BOUNDS.width + marginX);
    this.camera.y = clamp(this.camera.y, WORLD_BOUNDS.y - marginY, WORLD_BOUNDS.height + marginY);
  }

  fit() {
    this.camera = { x: WORLD_BOUNDS.width / 2, y: WORLD_BOUNDS.height / 2, zoom: 1 };
    this.invalidate("topology");
    this.callbacks.onCamera?.({ ...this.camera });
  }

  zoomBy(factor) {
    this.zoomAt(this.width / 2, this.height / 2, factor);
  }

  focusNode(publicId) {
    const node = this.nodeByPublicId.get(publicId);
    if (!node) return;
    this.camera = { x: node.x, y: node.y, zoom: 2.1 };
    this.invalidate("topology");
  }

  focusCluster(clusterId) {
    const cluster = this.clusters.find((item) => item.id === clusterId);
    if (!cluster) return;
    this.camera = { x: cluster.x, y: cluster.y, zoom: 1.65 };
    this.invalidate("topology");
  }

  publishDiagnostics() {
    globalThis.__lagoonDiagnostics = {
      entityCount: this.nodes.length,
      visibleCount: this.visibleIds.size,
      drawnNodeCount: this.stats.lastDrawnNodes,
      drawnLinkCount: this.stats.lastDrawnLinks,
      lod: this.stats.lastLod,
      dpr: this.dpr,
      backingPixels: this.canvas.width * this.canvas.height,
      frameCount: this.stats.frameCount,
      topologyBuilds: this.stats.topologyBuilds,
      backdropBuilds: this.stats.backdropBuilds,
      scheduledFrame: Boolean(this.frame),
      paused: this.paused,
      hidden: this.hidden,
      assetFailures: this.assets.failed.slice(),
    };
  }

  destroy() {
    this.abortAssets.abort();
    this.resizeObserver?.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
    if (this.pointerFrame) cancelAnimationFrame(this.pointerFrame);
    if (this.resizeFrame) cancelAnimationFrame(this.resizeFrame);
    delete globalThis.__lagoonDiagnostics;
  }
}
