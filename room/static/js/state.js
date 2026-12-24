export const state = {page: null, layout: null, offline: false, activePanel: null};

async function getJSON(url) {
  const ctl = new AbortController();
  const timeout = setTimeout(() => ctl.abort(), 7000);
  try {
    const result = await fetch(url, {cache: "no-store", credentials: "omit", signal: ctl.signal});
    if (!result.ok) throw new Error("Room unavailable");
    return await result.json();
  } finally {
    clearTimeout(timeout);
  }
}

export async function loadLayout() {
  state.layout = await getJSON("/assets/krabs-lagoon/layout-v3.json");
}

export async function loadPageState() {
  const next = await getJSON("/api/page/state");
  if (next.schema !== 1 || !["demo", "serial"].includes(next.mode) ||
      !Array.isArray(next.messages) || !Array.isArray(next.nodes) || !Array.isArray(next.packets)) {
    throw new Error("Unexpected room response");
  }
  state.page = next;
  state.offline = false;
}
