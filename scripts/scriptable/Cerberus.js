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
// Widgets: add a Scriptable widget, choose this script, and optionally set its
// Parameter to "status", "games", a PC's name, or both as in "games:Office".
// Small and Lock Screen widgets show the status unless told otherwise, medium and
// large ones the recently played games.
//
// Shortcuts and Siri: give Scriptable's "Run Script" action a Parameter such as
// "status", "wake", "sleep", "shut down", "lock", "switch to Living Room" or
// "play Hades". Start it with a PC's name and a colon to pick that PC.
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

const pcId = (pc) => pc.id || `pc:${address(pc)}`;

/**
 * The saved PCs and settings as the web app keeps them. `open` is what a widget
 * tap or a command asked for: the PC to show, and a game to start on it or a
 * profile to wake it into ("*" to only wake it).
 */
function seed(open = {}) {
  const servers = store.servers.map((pc) => ({
    ...pc,
    id: pcId(pc),
    bearerToken: tokenFor(pc),
  }));
  // With no PCs, an empty one stops the app assuming the page's own host.
  if (!servers.length) servers.push({ id: "pc:new", pcHost: "" });
  const asked = servers.find((pc) => pc.id === open.pc);
  const active = asked || servers[store.activeServer] || servers[0];
  return {
    ...cache,
    ...(asked && open.game ? { "cerberus.launch": open.game } : null),
    ...(asked && open.wake ? { "cerberus.wake": open.wake } : null),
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

/** Keeps a PC's profile names, so a command can name one while the PC sleeps. */
function rememberProfiles(pc, health) {
  if (!Array.isArray(health?.profiles)) return;
  const key = `profiles.${pcId(pc)}`;
  const value = JSON.stringify(health.profiles.map(({ id, name }) => ({ id, name })));
  if (cache[key] === value) return;
  cache[key] = value;
  local.writeString(localPath(CACHE_FILE), JSON.stringify(cache));
}

/** A list the script has kept for a PC, such as its games. */
function cached(key) {
  try {
    return JSON.parse(cache[key] || "[]");
  } catch (e) {
    return [];
  }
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
    const status = call.response.statusCode;
    if (status === 200 && url.endsWith("/api/health")) {
      const pc = store.servers.find((s) => url.toLowerCase() === `http://${address(s)}/api/health`);
      if (pc) {
        try {
          rememberProfiles(pc, JSON.parse(text));
        } catch (e) {
          console.error(e);
        }
      }
    }
    return { status, text };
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

// ---------------------------------------------------------------- widgets

const STATUS_FILE = "cerberus-status.json";
const THUMBS = "cerberus-thumbs";
const COLORS = {
  background: "#171a21",
  text: "#ffffff",
  muted: "#8f98a0",
  accent: "#66c0f4",
  online: "#a4d007",
  warning: "#e5a50a",
};
const color = (name) => new Color(COLORS[name]);

/** "status", "games:Office" or "Office": what to show, and for which PC. */
function widgetChoice(parameter, family) {
  const parts = String(parameter || "").split(":").map((part) => part.trim());
  const first = parts[0].toLowerCase();
  const kind = first === "status" || first === "games" ? first : null;
  return {
    kind: kind || (family === "medium" || family === "large" ? "games" : "status"),
    name: (kind ? parts.slice(1) : parts).join(":").toLowerCase(),
  };
}

function findPc(name) {
  const pcs = store.servers.filter((pc) => String(pc.pcHost || "").trim());
  if (!name) return pcs.includes(store.servers[store.activeServer]) ? store.servers[store.activeServer] : pcs[0];
  return pcs.find((pc) =>
    [pc.name, pc.pcName, pc.pcHost].some((label) => String(label || "").trim().toLowerCase() === name));
}

const pcLabel = (pc) => String(pc.name || pc.pcName || pc.pcHost).trim();

/** The link a tap opens: this script, showing a PC and perhaps acting on it. */
function tapUrl(pc, game, wake) {
  const base = URLScheme.forRunningScript();
  const query = `pc=${encodeURIComponent(pcId(pc))}` +
    (game ? `&game=${encodeURIComponent(game.id)}` : "") +
    (wake ? `&wake=${encodeURIComponent(wake)}` : "");
  return `${base}${base.includes("?") ? "&" : "?"}${query}`;
}

/**
 * A PC's JSON answer. Status 0 when it cannot be reached. A widget has only a few
 * seconds to draw, hence the short default timeout.
 */
async function ask(pc, endpoint, { method = "GET", seconds = 5 } = {}) {
  const token = tokenFor(pc);
  const call = new Request(`http://${address(pc)}${endpoint}`);
  call.method = method;
  if (token) call.headers = { Authorization: `Bearer ${token}` };
  call.allowInsecureRequest = true;
  call.timeoutInterval = seconds;
  try {
    const text = await call.loadString();
    const status = call.response.statusCode;
    return { status, data: status === 200 ? JSON.parse(text) : null };
  } catch (e) {
    return { status: 0, data: null };
  }
}

/** What the status widget says, remembering when the PC last answered. */
async function pcStatus(pc) {
  const file = localPath(STATUS_FILE);
  let seen = {};
  try {
    if (local.fileExists(file)) seen = JSON.parse(local.readString(file));
  } catch (e) {
    seen = {};
  }
  const { status, data } = await ask(pc, "/api/health");
  if (status === 401) return { state: "Sign in needed", tint: "warning", detail: "Tap to sign in." };
  if (status === 403) return { state: "No password set", tint: "warning", detail: "Set one on the PC." };
  const last = seen[pcId(pc)];
  if (!data) {
    // Off, asleep, or this iPhone is away from its network: they look the same.
    return {
      state: "Unreachable",
      tint: "muted",
      detail: last ? `Last: ${last.profile}` : "Asleep, or out of reach.",
      lastSeen: last ? new Date(last.at) : null,
    };
  }
  rememberProfiles(pc, data);
  const profile = data.activeProfileName || "Awake";
  seen[pcId(pc)] = { profile, at: Date.now() };
  local.writeString(file, JSON.stringify(seen));
  const game = data.frozenGame?.name || data.metrics?.frameAppName;
  return {
    state: data.signedOut ? "Signed out" : data.streamingActive ? "Streaming" : data.locked ? "Locked" : "Awake",
    tint: "online",
    detail: profile,
    game: data.signedOut ? null : game,
  };
}

function addText(parent, text, size, tint = "text", weight = "regular") {
  const line = parent.addText(text);
  line.font = Font[`${weight}SystemFont`](size);
  line.textColor = color(tint);
  line.lineLimit = 1;
  line.minimumScaleFactor = 0.7;
  return line;
}

function addTime(parent, label, date) {
  const row = parent.addStack();
  addText(row, `${label} `, 10, "muted");
  const time = row.addDate(date);
  time.applyTimeStyle();
  time.font = Font.regularSystemFont(10);
  time.textColor = color("muted");
}

async function statusWidget(widget, pc, family) {
  const status = await pcStatus(pc);
  widget.url = tapUrl(pc);
  if (family === "accessoryInline") {
    widget.addText(`${pcLabel(pc)}: ${status.state}`);
    return;
  }
  if (family === "accessoryCircular") {
    widget.addAccessoryWidgetBackground = true;
    const icon = widget.addImage(SFSymbol.named(status.tint === "online" ? "desktopcomputer" : "moon.zzz").image);
    icon.imageSize = new Size(28, 28);
    icon.centerAlignImage();
    return;
  }
  if (family === "accessoryRectangular") {
    widget.addText(pcLabel(pc)).font = Font.semiboldSystemFont(14);
    widget.addText(status.state).font = Font.regularSystemFont(12);
    widget.addText(status.game || status.detail).font = Font.regularSystemFont(12);
    return;
  }
  addText(widget, pcLabel(pc), 13, "muted", "semibold");
  widget.addSpacer(6);
  addText(widget, status.state, 22, status.tint, "bold");
  addText(widget, status.detail, 13);
  if (status.game) addText(widget, status.game, 13, "accent", "medium");
  widget.addSpacer();
  if (status.lastSeen) addTime(widget, "Last seen", status.lastSeen);
  addTime(widget, "As of", new Date());
}

/** The same name the web app saves a cover under (coverName in gameCache.ts). */
const coverName = (game) =>
  `${game.id}-${game.artUrl?.split("?v=")[1]?.replace(/\W/g, "") ?? ""}.img`;

/** The newest library the PC will give, or the saved one. */
async function recentGames(pc) {
  const key = `games.${pcId(pc)}`;
  const { data } = await ask(pc, "/api/games");
  if (Array.isArray(data?.games)) {
    cache[key] = JSON.stringify(data.games);
    local.writeString(localPath(CACHE_FILE), JSON.stringify(cache));
    return data.games;
  }
  return cached(key);
}

/** A small copy of a cover, as widgets have little memory. Null if there is none. */
async function thumbnail(pc, game) {
  const folder = safeName(pcId(pc));
  const name = safeName(coverName(game));
  const directory = localPath(THUMBS, folder);
  const file = local.joinPath(directory, `${name}.jpg`);
  if (local.fileExists(file)) return Image.fromFile(file);
  const original = localPath(COVERS, folder, name);
  if (!local.fileExists(original)) {
    if (!game.artUrl?.startsWith("/")) return null;
    await cover({ folder, name, url: `http://${address(pc)}${game.artUrl}`, token: tokenFor(pc) });
    if (!local.fileExists(original)) return null;
  }
  const image = Image.fromFile(original);
  if (!image) return null;
  const canvas = new DrawContext();
  canvas.size = new Size(200, 300);
  canvas.respectScreenScale = false;
  const scale = Math.max(200 / image.size.width, 300 / image.size.height);
  const width = image.size.width * scale;
  const height = image.size.height * scale;
  canvas.drawImageInRect(image, new Rect((200 - width) / 2, (300 - height) / 2, width, height));
  const small = canvas.getImage();
  local.createDirectory(directory, true);
  local.writeImage(file, small);
  return small;
}

async function addTile(row, pc, game, width, small) {
  const tile = row.addStack();
  tile.size = new Size(width, width * 1.5);
  tile.cornerRadius = 4;
  tile.centerAlignContent();
  // A small widget is one tap target, set on the widget itself.
  if (!small) tile.url = tapUrl(pc, game);
  const image = await thumbnail(pc, game).catch(() => null);
  if (image) {
    tile.addImage(image).imageSize = new Size(width, width * 1.5);
    return;
  }
  tile.backgroundColor = new Color("#2a475e");
  tile.setPadding(4, 4, 4, 4);
  const label = addText(tile, game.name, 10, "text", "semibold");
  label.lineLimit = 4;
  label.centerAlignText();
}

async function gamesWidget(widget, pc, family) {
  const small = family === "small";
  const rows = family === "large" || family === "extraLarge" ? 2 : 1;
  const columns = small ? 1 : 4;
  const width = small ? 72 : rows > 1 ? 70 : 66;
  const games = (await recentGames(pc)).slice(0, rows * columns);
  widget.url = tapUrl(pc, small ? games[0] : null);
  addText(widget, small ? pcLabel(pc) : `RECENT GAMES · ${pcLabel(pc)}`, 11, "muted", "semibold");
  widget.addSpacer(6);
  if (!games.length) {
    addText(widget, "Open this PC in Cerberus once to load its games.", 12).lineLimit = 3;
    return;
  }
  for (let start = 0; start < games.length; start += columns) {
    if (start) widget.addSpacer(8);
    const row = widget.addStack();
    if (small) row.addSpacer();
    for (const [i, game] of games.slice(start, start + columns).entries()) {
      if (i) row.addSpacer(8);
      await addTile(row, pc, game, width, small);
    }
    row.addSpacer();
  }
  widget.addSpacer();
}

async function showWidget() {
  const family = config.widgetFamily || "small";
  const widget = new ListWidget();
  if (!family.startsWith("accessory")) widget.backgroundColor = color("background");
  // The earliest iOS may refresh it. It often waits longer.
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  try {
    await readStore();
    readCache();
    const { kind, name } = widgetChoice(args.widgetParameter, family);
    const pc = findPc(name);
    if (!pc) {
      addText(widget, name ? `No PC named ${name}.` : "Add a PC in Cerberus.", 12).lineLimit = 3;
    } else if (kind === "games" && !family.startsWith("accessory")) {
      await gamesWidget(widget, pc, family);
    } else {
      await statusWidget(widget, pc, family);
    }
  } catch (e) {
    console.error(e);
    addText(widget, `Cerberus: ${e.message || e}`, 12).lineLimit = 4;
  }
  Script.setWidget(widget);
}

// ---------------------------------------------------------------- Shortcuts and Siri

/** Names as they are said or typed: no case, spaces or punctuation. */
const plain = (text) => String(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The items a name could mean: an exact match, else those starting with or containing it. */
function matches(items, name) {
  const wanted = plain(name);
  if (!wanted) return [];
  const exact = items.find((item) => plain(item.name) === wanted);
  if (exact) return [exact];
  const starting = items.filter((item) => plain(item.name).startsWith(wanted));
  return starting.length ? starting : items.filter((item) => plain(item.name).includes(wanted));
}

/** "Office: play Hades" is for the PC called Office; "Halo: Reach" is just a game. */
function commandTarget(command) {
  const text = String(command ?? "").trim();
  const colon = text.indexOf(":");
  if (colon > 0) {
    const pc = findPc(text.slice(0, colon).trim().toLowerCase());
    if (pc) return { pc, text: text.slice(colon + 1).trim() };
  }
  return { pc: findPc(""), text };
}

/** Opens the app to finish a command: waking runs a shortcut, which can't run inside this one. */
function handOff(pc, game, wake, what) {
  Safari.open(tapUrl(pc, game, wake));
  return `${pcLabel(pc)} is asleep. Opening Cerberus to wake it${what}.`;
}

/** Carries out a command and says what happened. */
async function runCommand(command) {
  const { pc, text } = commandTarget(command);
  if (!pc) return "Add a PC in Cerberus first.";
  const label = pcLabel(pc);
  const word = plain(text) || "status";

  const { status, data: health } = await ask(pc, "/api/health");
  if (status === 401) return `Open Cerberus and sign in to ${label}.`;
  if (status === 403) return `Set a password on ${label} first.`;
  if (status && !health) return `${label} answered with an error (${status}).`;
  if (health) rememberProfiles(pc, health);

  if (word === "status") {
    if (!health) return `${label} is asleep or out of reach.`;
    const game = health.frozenGame?.name || health.metrics?.frameAppName;
    return `${label} is awake, on ${health.activeProfileName || "an unknown profile"}` +
      (health.signedOut ? ", signed out." : game ? `, running ${game}.` : ".");
  }
  if (word === "wake" || word === "wakeup") {
    return health ? `${label} is already awake.` : handOff(pc, null, "*", "");
  }

  const power = {
    sleep: ["/api/sleep", "is going to sleep"],
    shutdown: ["/api/shutdown", "is shutting down"],
    lock: ["/api/lock", "is locked"],
  }[word];
  if (power) {
    if (!health) return `${label} is already asleep or out of reach.`;
    const done = await ask(pc, power[0], { method: "POST" });
    return done.status === 200 ? `${label} ${power[1]}.` : `${label} could not do that.`;
  }

  const [, verb = "", name = text] = /^(switch(?: to)?|play|launch|start)\s+(.+)$/i.exec(text) || [];
  const action = verb.toLowerCase();

  if (action !== "play" && action !== "launch") {
    const profiles = matches(health?.profiles || cached(`profiles.${pcId(pc)}`), name);
    if (profiles.length > 1) return `Which one: ${profiles.map((p) => p.name).join(", ")}?`;
    if (profiles.length) {
      const [profile] = profiles;
      if (!health) return handOff(pc, null, profile.id, ` into ${profile.name}`);
      const done = await ask(pc, `/api/mode/${encodeURIComponent(profile.id)}`, { method: "POST", seconds: 25 });
      if (done.status !== 200) return `${label} could not switch to ${profile.name}.`;
      return done.data?.status === "pending"
        ? `${label} will switch to ${profile.name} when it can.`
        : `${label} switched to ${profile.name}.`;
    }
  }

  if (!action.startsWith("switch")) {
    const games = matches(await recentGames(pc), name);
    if (games.length > 1) return `Which one: ${games.slice(0, 5).map((g) => g.name).join(", ")}?`;
    if (games.length) {
      const [game] = games;
      if (!health) return handOff(pc, game, null, ` and start ${game.name}`);
      if (health.signedOut) return `Nobody is signed in to ${label}, so ${game.name} was not started.`;
      const done = await ask(pc, `/api/games/${encodeURIComponent(game.id)}/launch`, { method: "POST" });
      if (done.status !== 200) return `${label} could not start ${game.name}.`;
      return `Started ${game.name} on ${label}` + (health.locked ? ", but it is locked." : ".");
    }
  }

  return `Cerberus found nothing called ${name} on ${label}.`;
}

async function answer(command) {
  let result;
  try {
    await readStore();
    readCache();
    result = await runCommand(command);
  } catch (e) {
    console.error(e);
    result = `Cerberus: ${e.message || e}`;
  }
  Script.setShortcutOutput(result);
  if (config.runsWithSiri) Speech.speak(result);
}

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
  const saved = JSON.stringify(seed(args.queryParameters)).replace(/</g, "\\u003c");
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

// A Shortcuts action's Parameter, or its text input.
const command = args.shortcutParameter ?? args.plainTexts?.[0];

if (config.runsInWidget) await showWidget();
else if (command != null || config.runsWithSiri) await answer(command);
else await main();
Script.complete();
// end of Cerberus.js
