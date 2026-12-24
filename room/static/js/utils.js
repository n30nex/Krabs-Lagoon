export const ASSET_ROOT = "/assets/krabs-lagoon/";

export function safe(value, fallback = "none") {
  return value === null || value === undefined || value === "" ? fallback : String(value);
}

export function escapeHtml(value) {
  return safe(value, "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[ch]);
}

export function clip(value, max = 24) {
  const text = safe(value);
  return text.length > max ? `${text.slice(0, Math.max(0, max - 3))}...` : text;
}

export function fmtTime(ts) {
  if (!ts) return "";
  return new Date(Number(ts) * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

export function fmtShortTime(ts) {
  if (!ts) return "";
  return new Date(Number(ts) * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function fmtAge(ts) {
  if (!ts) return "pending";
  const seconds = Math.max(0, Math.round(Date.now() / 1000 - Number(ts)));
  if (seconds < 5) return "now";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.round(minutes / 60)}h`;
}

export function shortKey(value) {
  const text = safe(value, "");
  if (!text) return "room";
  return text.length > 10 ? `${text.slice(0, 4)}...${text.slice(-4)}` : text;
}

export function initials(name) {
  const parts = safe(name, "??")
    .replace(/[^a-z0-9 ]/gi, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (parts.length ? parts.slice(0, 2).map(part => part[0]).join("") : "??").toUpperCase();
}

export function hashHue(value) {
  let hash = 0;
  for (const ch of safe(value, "")) hash = ((hash << 5) - hash + ch.charCodeAt(0)) | 0;
  return Math.abs(hash) % 360;
}

export function avatarStyle(seed) {
  const hue = hashHue(seed);
  return `--avatar-hue:${hue};color:hsl(${hue} 92% 74%);text-shadow:0 0 .42rem hsl(${hue} 92% 58% / .62)`;
}

export function isMobileRoom() {
  return window.matchMedia("(max-width: 760px), (orientation: portrait)").matches;
}

export function isUltrawideRoom() {
  return !isMobileRoom() && window.matchMedia("(min-aspect-ratio: 21/9)").matches;
}

export function activeMode() {
  if (isMobileRoom()) return "mobile";
  if (isUltrawideRoom()) return "ultrawide";
  return "desktop";
}

function solveLinearSystem(matrix, vector) {
  const n = vector.length;
  const a = matrix.map((row, i) => row.concat(vector[i]));
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    [a[col], a[pivot]] = [a[pivot], a[col]];
    const div = a[col][col] || 1;
    for (let j = col; j <= n; j += 1) a[col][j] /= div;
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = a[row][col];
      for (let j = col; j <= n; j += 1) a[row][j] -= factor * a[col][j];
    }
  }
  return a.map(row => row[n]);
}

export function matrix3dForQuad(width, height, destination) {
  const source = [[0, 0], [width, 0], [width, height], [0, height]];
  const matrix = [];
  const vector = [];
  for (let i = 0; i < 4; i += 1) {
    const [x, y] = source[i];
    const [X, Y] = destination[i];
    matrix.push([x, y, 1, 0, 0, 0, -x * X, -y * X]);
    vector.push(X);
    matrix.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]);
    vector.push(Y);
  }
  const [a, b, c, d, e, f, g, h] = solveLinearSystem(matrix, vector);
  return [a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, 1];
}
