const ROOT = new URL("../../art/", import.meta.url);

async function fetchJson(path, signal) {
  const response = await fetch(path, { method: "GET", cache: "force-cache", signal });
  if (!response.ok) throw new Error(`Asset manifest returned ${response.status}`);
  return response.json();
}

async function decodeImage(path, signal) {
  if (signal?.aborted) throw signal.reason;
  const image = new Image();
  image.decoding = "async";
  image.src = path;
  await image.decode();
  if (signal?.aborted) throw signal.reason;
  return image;
}

function validateAtlas(atlas) {
  if (!atlas || !Number.isFinite(atlas.width) || !Number.isFinite(atlas.height) || !atlas.filename) return false;
  const names = new Set();
  for (const [name, sprite] of Object.entries(atlas.sprites || {})) {
    if (names.has(name) || !Number.isFinite(sprite.x) || !Number.isFinite(sprite.y) || !Number.isFinite(sprite.width) || !Number.isFinite(sprite.height)) return false;
    if (sprite.x < 0 || sprite.y < 0 || sprite.x + sprite.width > atlas.width || sprite.y + sprite.height > atlas.height) return false;
    names.add(name);
  }
  return names.size > 0;
}

function bestBackdrop(entries, targetWidth, type) {
  const choices = entries.filter((entry) => entry.type === type).sort((a, b) => a.width - b.width);
  return choices.find((entry) => entry.width >= targetWidth) || choices.at(-1) || null;
}

export async function loadRuntimeAssets(targetWidth, signal) {
  const result = { backdrop: null, atlas: null, atlasMeta: null, failed: [] };
  try {
    const runtime = await fetchJson(new URL("runtime-manifest.generated.json", ROOT), signal);
    const preferred = bestBackdrop(runtime.backdrops || [], targetWidth, "image/avif");
    const fallback = bestBackdrop(runtime.backdrops || [], targetWidth, "image/webp");
    try {
      result.backdrop = await decodeImage(`${ROOT}${preferred?.filename || fallback?.filename}`, signal);
    } catch {
      if (fallback && fallback.filename !== preferred?.filename) result.backdrop = await decodeImage(`${ROOT}${fallback.filename}`, signal);
      else result.failed.push("backdrop");
    }
    if (validateAtlas(runtime.atlas)) {
      try {
        result.atlas = await decodeImage(`${ROOT}${runtime.atlas.filename}`, signal);
        result.atlasMeta = runtime.atlas;
      } catch {
        result.failed.push("atlas");
      }
    } else {
      result.failed.push("atlas metadata");
    }
    result.transferBytes = (preferred || fallback)?.bytes + (runtime.atlas?.bytes || 0);
  } catch {
    result.failed.push("runtime manifest");
  }
  return result;
}
