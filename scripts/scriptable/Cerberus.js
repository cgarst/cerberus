// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: desktop;

// Cerberus "Manage PCs" for Scriptable.
//
// This script is only what a web page cannot do: keep the PC list and sign-ins,
// reach the PCs, and wake them. The screens are the web app itself, carried in
// cerberus-ui.html beside this script, so they work with every PC off.
//
// To install, put this script in Scriptable's folder and run it. It downloads the
// rest, and offers newer releases when there are any.
//
// Files beside this script:
//   cerberus-ui.html   the screens, downloaded by this script
//   cerberus-pcs.json  your PCs, in the Cerberus app's backup format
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
const SHELL_URL = "http://cerberus.shell/group";

let files;
try {
  files = FileManager.iCloud();
  files.documentsDirectory();
} catch (e) {
  files = FileManager.local();
}
const path = (name) => files.joinPath(files.documentsDirectory(), name);
const sleep = (ms) => new Promise((resolve) => Timer.schedule(ms, false, resolve));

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

/** The saved PCs as the web app keeps them. */
function seed() {
  const servers = store.servers.map((pc) => ({ ...pc, id: `pc:${address(pc)}`, bearerToken: tokenFor(pc) }));
  // With no PCs, an empty one stops the app assuming the page's own host.
  if (!servers.length) servers.push({ id: "pc:new", pcHost: "" });
  return {
    servers: JSON.stringify({ servers, activeServerId: servers[0].id }),
    broadcast_seconds: String(store.broadcastSeconds || 10),
  };
}

function save({ key, value }) {
  if (key === "broadcast_seconds") {
    store.broadcastSeconds = Number(value) || 10;
  } else {
    const servers = JSON.parse(value).servers.filter((pc) => String(pc.pcHost || "").trim());
    // An app that failed to load its settings has one blank PC. Keep the file then.
    if (!servers.length && store.servers.length > 1) return;
    const kept = new Set(servers.map(address));
    for (const old of store.servers) {
      if (!kept.has(address(old)) && Keychain.contains(tokenKey(old))) Keychain.remove(tokenKey(old));
    }
    store.servers = servers.map(({ id, bearerToken, ...pc }) => {
      Keychain.set(tokenKey(pc), JSON.stringify(bearerToken || ""));
      return pc;
    });
  }
  files.writeString(path(PCS_FILE), JSON.stringify(store, null, 2));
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
  open: (data) => openPc(data),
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
/** What the web view shows: "home", "web" (a PC's own web UI) or "loading". */
let screen = "loading";
let replies = [];

async function showHome() {
  screen = "loading";
  replies = [];
  const saved = JSON.stringify(seed()).replace(/</g, "\\u003c");
  await view.loadHTML(ui.replace("/*SEED*/ null", () => saved), SHELL_URL);
  screen = "home";
}

/** Runs on the PC's own origin: tells its web UI who opened it, and signs it in. */
function prepare(token) {
  localStorage.setItem("cerberus_shell", "1");
  if (!token) return;
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem("servers"));
  } catch (e) {}
  if (!saved || !Array.isArray(saved.servers)) saved = { servers: [] };
  const port = Number(location.port) || 80;
  let server = saved.servers.find(
    (s) => String(s.pcHost).toLowerCase() === location.hostname && s.pcPort === port);
  if (!server) {
    server = { id: "default", pcHost: location.hostname, pcPort: port };
    saved.servers = saved.servers.filter((s) => s.id !== server.id).concat(server);
  }
  server.bearerToken = token;
  saved.activeServerId = server.id;
  localStorage.setItem("servers", JSON.stringify(saved));
}

/**
 * Stops pinching from zooming the page. Set from here so it also covers a PC on
 * an older Cerberus. Safe to run again and again.
 */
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

/**
 * Reports whether the web UI asked to go back. A PC on an older Cerberus has no
 * button for that, so it gets one here.
 */
const WEB_CHECK = `(() => {
  if (!document.documentElement.dataset.cerberusShell && !document.getElementById("cerberus-back")) {
    const button = document.createElement("button");
    button.id = "cerberus-back";
    button.textContent = "Manage PCs";
    button.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:2147483647;padding:10px 16px;" +
      "border-radius:999px;border:1px solid #1a9fff;background:#171d25;color:#1a9fff";
    button.onclick = () => { window.cerberusBack = true; };
    document.documentElement.style.background = "#171a21";
    document.body.appendChild(button);
  }
  return Boolean(window.cerberusBack);
})()`;

async function openPc({ url, token, path: route }) {
  screen = "loading";
  try {
    // A page on the PC's origin that does not run the web UI, so this is in
    // place before the web UI first reads it.
    await view.loadURL(`${url}/api/auth/status`);
    await view.evaluateJavaScript(`(${prepare})(${JSON.stringify(token)}); null`, false);
    await view.loadURL(url + route);
    screen = "web";
  } catch (e) {
    await showHome();
    await notify("Could not open the web UI", String(e.message || e));
  }
}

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
  } catch (e) {
    await notify("Cerberus cannot start", `Check ${UI_FILE} and ${PCS_FILE}. ${e.message || e}`);
    return;
  }

  view = new WebView();
  await showHome();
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
    if (closed || screen === "loading") continue;
    try {
      if (screen === "web") {
        if (await run(`${NO_ZOOM} ${WEB_CHECK}`)) await showHome();
        continue;
      }
      const due = replies.splice(0).map(
        ({ id, value }) => `CerberusShell.reply(${JSON.stringify(id)}, ${JSON.stringify(value ?? null)});`);
      const taken = await run(`${NO_ZOOM} ${due.join("")} window.CerberusShell ? CerberusShell.take() : "[]"`);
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
