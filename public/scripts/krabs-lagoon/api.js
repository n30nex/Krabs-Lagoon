const SOURCE = new URL("../../data/snapshot.json", import.meta.url);

export class LagoonApi {
  async refresh() {
    this.abort();
    const controller = this.controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), 9000);
    try {
      const response = await fetch(SOURCE, { cache: "no-store", credentials: "omit", signal: controller.signal });
      if (!response.ok) throw new Error("Snapshot unavailable");
      return await response.json();
    } finally {
      clearTimeout(timer);
      if (this.controller === controller) this.controller = null;
    }
  }

  abort() { this.controller?.abort(); }
  destroy() { this.abort(); }
}
