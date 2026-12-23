// Runs in the page before the web app: hands the app's requests to Cerberus.js,
// which Scriptable lets reach the PCs, and tells it when settings change.
(() => {
  let outbox = [];
  const waiting = {};
  let nextId = 0;

  const call = (type, data) =>
    new Promise((resolve, reject) => {
      const id = String(++nextId);
      waiting[id] = { resolve, reject };
      outbox.push({ id, type, data });
    });

  window.CerberusShell = {
    call,
    take() {
      const taken = JSON.stringify(outbox);
      outbox = [];
      return taken;
    },
    reply(id, value) {
      const request = waiting[id];
      if (!request) return;
      delete waiting[id];
      request.resolve(value);
    },
  };

  // Replaced by the script with the saved PCs, settings and game lists.
  const seed = /*SEED*/ null;
  const { setItem, removeItem } = Storage.prototype;
  if (seed) {
    // The script's copy is the one that counts.
    localStorage.clear();
    for (const [key, value] of Object.entries(seed)) setItem.call(localStorage, key, value);
  }
  const kept = /^(servers|broadcast_seconds|launch_screen|cerberus\.gameSort|games\..+|tvs\..+)$/;
  const tell = (storage, key, value) => {
    if (storage === localStorage && kept.test(key)) call("save", { key, value });
  };
  Storage.prototype.setItem = function (key, value) {
    setItem.call(this, key, value);
    tell(this, key, String(value));
  };
  Storage.prototype.removeItem = function (key) {
    removeItem.call(this, key);
    tell(this, key, null);
  };

  const pageFetch = window.fetch.bind(window);
  window.fetch = async (url, options = {}) => {
    if (!/^https?:/i.test(String(url))) return pageFetch(url, options);
    // This page's own address has no server behind it.
    if (new URL(url).hostname === "cerberus.shell") throw new TypeError("Network request failed");
    const reply = call("fetch", {
      url: String(url),
      method: options.method || "GET",
      headers: options.headers || {},
      body: options.body || null,
    });
    const aborted = new Promise((_, reject) => {
      options.signal?.addEventListener("abort", () =>
        reject(new DOMException("Aborted", "AbortError"))
      );
    });
    const { status, text } = await Promise.race([reply, aborted]);
    if (!status) throw new TypeError("Network request failed");
    return new Response(status === 204 ? null : text, { status });
  };
})();
