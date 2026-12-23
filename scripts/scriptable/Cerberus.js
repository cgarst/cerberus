// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: desktop;

// Cerberus for Scriptable.
//
// This script is only what a web page cannot do: keep the PC list and sign-ins,
// reach the PCs, keep cover art, and wake PCs. The screens are the web app itself, carried in
// cerberus-ui.html beside this script, so they work with every PC off.
//
// To install, put this script in Scriptable's folder and run it. It downloads the
// rest, and offers newer releases when there are any.
//
// Files beside this script:
//   cerberus-ui.html   the screens, downloaded by this script
//   cerberus-pcs.json  your PCs, in the Cerberus app's backup format
// Game lists and cover art are kept in Scriptable's storage on this iPhone only,
// so they show while the PCs are asleep.
//
// Waking needs a shortcut called SendWOL that sends a Wake-on-LAN packet to the
// MAC address given as its input (for example WebSSH's action).

// Stamped by scripts/scriptable/build.mjs. A "dev" build never updates itself.
const VERSION = "dev";
const CHANNEL = "alpha";
const MANIFEST_URL = "https://raw.githubusercontent.com/cgarst/cerberus/updates/update.json";

const SHORTCUT = "SendWOL";
const UI_FILE = "cerberus-ui.html";
const PCS_FILE = "cerberus-pcs.json";
const CACHE_FILE = "cerberus-cache.json";
const COVERS = "cerberus-covers";
const SHELL_URL = "http://cerberus.shell/";
/** How much to hand the page at once, so that many covers don't stall it. */
const REPLY_LIMIT = 2_000_000;

let files;
try {
  files = FileManager.iCloud();
  files.documentsDirectory();
} catch (e) {
  files = FileManager.local();
}
const path = (name) => files.joinPath(files.documentsDirectory(), name);
const sleep = (ms) => new Promise((resolve) => Timer.schedule(ms, false, resolve));

// Never in iCloud: it can all be fetched again.
const local = FileManager.local();
const localPath = (...names) => names.reduce((a, b) => local.joinPath(a, b), local.documentsDirectory());

async function notify(title, body) {
  const alert = new Alert();
  alert.title = title;
  alert.message = body;
  alert.addCancelAction("OK");
  await alert.presentAlert();
}

async function read(name) {
  await files.downloadFileFromiCloud(path(name));
  return files.readString(path(name));
}

// ---------------------------------------------------------------- PCs

const address = (pc) =>
  `${String(pc.pcHost || "").trim().toLowerCase()}:${Number(pc.pcPort) || 8090}`;
const tokenKey = (pc) => `cerberus.token.${address(pc)}`;
const tokenFor = (pc) => {
  try {
    return Keychain.contains(tokenKey(pc)) ? JSON.parse(Keychain.get(tokenKey(pc))) : "";
  } catch (e) {
    return "";
  }
};

let store = { type: "cerberus-client-backup", version: 1, broadcastSeconds: 10, activeServer: 0, servers: [] };

async function readStore() {
  if (!files.fileExists(path(PCS_FILE))) return;
  const data = JSON.parse(await read(PCS_FILE));
  if (!data || data.type !== "cerberus-client-backup" || data.version !== 1 || !Array.isArray(data.servers)) {
    throw new Error("Not a Cerberus backup.");
  }
  store = data;
}

/** Page storage the script keeps, besides the PCs and their settings. */
let cache = {};

function readCache() {
  try {
    const file = localPath(CACHE_FILE);
    if (local.fileExists(file)) cache = JSON.parse(local.readString(file));
  } catch (e) {
    cache = {};
  }
}

/** The saved PCs and settings as the web app keeps them. */
function seed() {
  const servers = store.servers.map((pc) => ({
    ...pc,
    id: pc.id || `pc:${address(pc)}`,
    bearerToken: tokenFor(pc),
  }));
  // With no PCs, an empty one stops the app assuming the page's own host.
  if (!servers.length) servers.push({ id: "pc:new", pcHost: "" });
  const active = servers[store.activeServer] || servers[0];
  return {
    ...cache,
    servers: JSON.stringify({ servers, activeServerId: active.id }),
    broadcast_seconds: String(store.broadcastSeconds || 10),
    launch_screen: store.launchScreen || "last-pc",
  };
}

/** `value` is null when the app removes the key. */
function save({ key, value }) {
  if (key === "servers") {
    if (value === null) return;
    const saved = JSON.parse(value);
    const servers = saved.servers.filter((pc) => String(pc.pcHost || "").trim());
    // An app that failed to load its settings has one blank PC. Keep the file then.
    if (!servers.length && store.servers.length > 1) return;
    const kept = new Set(servers.map(address));
    for (const old of store.servers) {
      if (!kept.has(address(old)) && Keychain.contains(tokenKey(old))) Keychain.remove(tokenKey(old));
    }
    store.activeServer = Math.max(0, servers.findIndex((pc) => pc.id === saved.activeServerId));
    store.servers = servers.map(({ bearerToken, ...pc }) => {
      Keychain.set(tokenKey(pc), JSON.stringify(bearerToken || ""));
      return pc;
    });
  } else if (key === "broadcast_seconds") {
    store.broadcastSeconds = Number(value) || 10;
  } else if (key === "launch_screen") {
    store.launchScreen = value;
  } else {
    if (value === null) delete cache[key];
    else cache[key] = value;
    local.writeString(localPath(CACHE_FILE), JSON.stringify(cache));
    return;
  }
  files.writeString(path(PCS_FILE), JSON.stringify(store, null, 2));
}

// ---------------------------------------------------------------- pictures

/** The page's bridge carries only text, so pictures go to it as data: URLs. */
const dataUrl = (data) => `data:image/jpeg;base64,${data.toBase64String()}`;

async function loadPicture(url, token) {
  const call = new Request(url);
  if (token) call.headers = { Authorization: `Bearer ${token}` };
  call.allowInsecureRequest = true;
  call.timeoutInterval = 25;
  const data = await call.load();
  return call.response.statusCode === 200 ? data : null;
}

/** A name from the app, made safe to use as a single file or folder name. */
const safeName = (name) => String(name).replace(/[^\w.-]/g, "_").replace(/^\.+/, "_");

/** A game's cover: the saved file, or downloaded and saved when a link is given. */
async function cover({ folder, name, url, token, read }) {
  const directory = localPath(COVERS, safeName(folder));
  const file = local.joinPath(directory, safeName(name));
  if (!local.fileExists(file)) {
    if (!url) return null;
    const data = await loadPicture(url, token);
    if (!data) return null;
    local.createDirectory(directory, true);
    local.write(file, data);
  }
  return read ? dataUrl(local.read(file)) : null;
}

/** Deletes a PC's covers, except the ones named. */
function pruneCovers({ folder, keep }) {
  const directory = localPath(COVERS, safeName(folder));
  if (!local.fileExists(directory)) return;
  if (!keep.length) {
    local.remove(directory);
    return;
  }
  const wanted = new Set(keep.map(safeName));
  for (const name of local.listContents(directory)) {
    if (!wanted.has(name)) local.remove(local.joinPath(directory, name));
  }
}

// ---------------------------------------------------------------- what the app asks for

async function request({ url, method, headers, body }) {
  const call = new Request(url);
  call.method = method;
  call.headers = headers;
  if (body) call.body = body;
  call.allowInsecureRequest = true;
  // The app gives up sooner where it matters.
  call.timeoutInterval = 25;
  try {
    const text = await call.loadString();
    return { status: call.response.statusCode, text };
  } catch (e) {
    return { status: 0, text: "" };
  }
}

/** Shortcuts can only run one at a time. */
let wakeQueue = Promise.resolve();

function wake({ mac }) {
  const turn = wakeQueue.then(async () => {
    const callback = new CallbackURL("shortcuts://x-callback-url/run-shortcut");
    callback.addParameter("name", SHORTCUT);
    callback.addParameter("input", "text");
    callback.addParameter("text", mac.trim().replace(/-/g, ":"));
    await callback.open();
  });
  wakeQueue = turn.catch(() => {});
  return turn;
}

async function confirm({ title, body, action }) {
  const alert = new Alert();
  alert.title = title;
  alert.message = body;
  alert.addDestructiveAction(action);
  alert.addCancelAction("Cancel");
  return (await alert.presentAlert()) === 0;
}

async function password({ name }) {
  const alert = new Alert();
  alert.title = `Sign in to ${name}`;
  alert.message = "Enter the Cerberus password.";
  alert.addSecureTextField("Password");
  alert.addAction("Sign In");
  alert.addCancelAction("Cancel");
  return (await alert.presentAlert()) === 0 ? alert.textFieldValue(0) : null;
}

const handlers = {
  fetch: request,
  save,
  // Null when sent, otherwise what to tell the user.
  wake: (data) => wake(data).then(() => null, () => `The ${SHORTCUT} shortcut did not finish.`),
  confirm,
  password,
  notify: ({ title, body }) => notify(title, body),
  cover: (data) => cover(data).catch(() => null),
  pruneCovers,
  image: ({ url, token }) =>
    loadPicture(url, token).then((data) => data && dataUrl(data), () => null),
};

// ---------------------------------------------------------------- updates

/** Above zero when release `a` is newer than `b`, such as 1.2.0 over 1.2.0-alpha.3. */
function compareVersions(a, b) {
  const [coreA, ...preA] = a.split("-");
  const [coreB, ...preB] = b.split("-");
  const numbers = coreA.localeCompare(coreB, "en", { numeric: true });
  if (numbers) return numbers;
  if (!preA.length || !preB.length) return preB.length - preA.length;
  return preA.join("-").localeCompare(preB.join("-"), "en", { numeric: true });
}

async function download(url, seconds) {
  if (!url.startsWith("https://")) throw new Error(`Refusing to download from ${url}`);
  const call = new Request(url);
  call.timeoutInterval = seconds;
  const text = await call.loadString();
  if (call.response.statusCode !== 200) throw new Error(`HTTP ${call.response.statusCode} from ${url}`);
  return text;
}

/** The channel's newest script release, or null. */
async function latestRelease() {
  const manifest = JSON.parse(await download(MANIFEST_URL, 8));
  return manifest.channels?.[CHANNEL]?.scriptable ?? null;
}

async function install(release) {
  const script = await download(release.scriptUrl, 30);
  const page = await download(release.uiUrl, 90);
  // Both must be whole, and the version they claim to be, before either is replaced.
  if (!script.includes(`const VERSION = "${release.version}";`) ||
      !script.trimEnd().endsWith("// end of Cerberus.js") ||
      !page.includes(`<meta name="cerberus-version" content="${release.version}">`) ||
      !page.trimEnd().endsWith("</html>")) {
    throw new Error("The download is incomplete.");
  }
  files.writeString(path(UI_FILE), page);
  files.writeString(module.filename, script);
}

async function offerUpdate() {
  if (VERSION === "dev") return;
  let release;
  try {
    release = await latestRelease();
  } catch (e) {
    // Offline, or GitHub is unreachable. The next run asks again.
    return;
  }
  if (!release || compareVersions(release.version, VERSION) <= 0) return;

  const alert = new Alert();
  alert.title = "Update Cerberus?";
  alert.message = `Version ${release.version} is available. You have ${VERSION}.`;
  alert.addAction("Update");
  alert.addCancelAction("Not now");
  if ((await alert.presentAlert()) !== 0) return;
  try {
    await install(release);
    await notify("Cerberus updated", "Close it and run it again.");
  } catch (e) {
    await notify("Update failed", String(e.message || e));
  }
}

// ---------------------------------------------------------------- web view

let view;
let ui;
/** False while the page is loading. */
let ready = false;
let replies = [];

async function showApp() {
  ready = false;
  replies = [];
  const saved = JSON.stringify(seed()).replace(/</g, "\\u003c");
  await view.loadHTML(ui.replace("/*SEED*/ null", () => saved), SHELL_URL);
  ready = true;
}

/** Stops pinching from zooming the page. Safe to run again and again. */
const NO_ZOOM = `(() => {
  const viewport = document.querySelector('meta[name="viewport"]');
  if (viewport && !viewport.content.includes("user-scalable")) {
    viewport.content += ", maximum-scale=1, user-scalable=no";
  }
  if (!window.cerberusNoZoom) {
    window.cerberusNoZoom = true;
    document.addEventListener("gesturestart", (e) => e.preventDefault(), { passive: false });
  }
})();`;

async function main() {
  try {
    if (!files.fileExists(path(UI_FILE))) {
      // A new install. This also brings the script up to the same release.
      const release = await latestRelease();
      if (!release) throw new Error(`No ${CHANNEL} release of the screens was found.`);
      await install(release);
    }
    ui = await read(UI_FILE);
    // Stop here rather than overwrite a file with a typo.
    await readStore();
    readCache();
  } catch (e) {
    await notify("Cerberus cannot start", `Check ${UI_FILE} and ${PCS_FILE}. ${e.message || e}`);
    return;
  }

  view = new WebView();
  await showApp();
  let closed = false;
  const dismissed = view.present(true).then(() => {
    closed = true;
    return null;
  });
  offerUpdate().catch((e) => console.error(e));
  // Never use evaluateJavaScript's completion() callback: waiting on it leaves
  // the web view black on a real iPhone.
  const run = (script) => Promise.race([view.evaluateJavaScript(script, false), dismissed]);

  while (!closed) {
    await Promise.race([sleep(100), dismissed]);
    if (closed || !ready) continue;
    try {
      let due = "";
      while (replies.length && due.length < REPLY_LIMIT) {
        const { id, value } = replies.shift();
        due += `CerberusShell.reply(${JSON.stringify(id)}, ${JSON.stringify(value ?? null)});`;
      }
      const taken = await run(`${NO_ZOOM} ${due} window.CerberusShell ? CerberusShell.take() : "[]"`);
      for (const { id, type, data } of JSON.parse(taken || "[]")) {
        Promise.resolve(handlers[type](data)).then(
          (value) => replies.push({ id, value }),
          (e) => console.error(e));
      }
    } catch (e) {
      // The page is between loads.
      console.error(e);
    }
  }
}

await main();
Script.complete();
// end of Cerberus.js
