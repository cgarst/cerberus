#!/usr/bin/env node
// Builds the Scriptable script: the web app as one HTML file, and Cerberus.js
// beside it. Run after `npm ci` in CerberusExpo:
//   node scripts/scriptable/build.mjs
// CERBERUS_VERSION and CERBERUS_CHANNEL stamp a release, which the script
// compares with update.json to offer updates.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "../../CerberusExpo");
const dist = join(here, "dist");
const version = process.env.CERBERUS_VERSION || "dev";
const channel = process.env.CERBERUS_CHANNEL || "alpha";
const web = mkdtempSync(join(tmpdir(), "cerberus-shell-"));

// --clear: a cached export would ignore the changed configuration.
execFileSync("npx", ["expo", "export", "-p", "web", "--clear", "--output-dir", web], {
  cwd: app,
  env: { ...process.env, CERBERUS_SHELL_BUILD: "1" },
  stdio: "inherit",
  shell: process.platform === "win32",
});

const asset = (url) => readFileSync(join(web, decodeURIComponent(url.split("?")[0])));
const scripts = [];
let html = readFileSync(join(web, "index.html"), "utf8")
  .replace(/<link rel="icon"[^>]*>/g, "")
  .replace(/<script src="([^"]+)"[^>]*><\/script>/g, (_, url) => {
    scripts.push(asset(url).toString("utf8"));
    return "";
  });

// Images and fonts become data URIs. Only the icon fonts the app draws are
// included; the others would add several megabytes.
const inline = (code) =>
  code.replace(/\/assets\/[\w@./%-]+\.(ttf|png)/g, (url, kind) => {
    // Some paths are only mentioned, not exported.
    if (!existsSync(join(web, decodeURIComponent(url)))) return url;
    if (kind === "ttf" && !/\/(Ionicons|MaterialCommunityIcons)\./.test(url)) return "data:,";
    const type = kind === "ttf" ? "font/ttf" : "image/png";
    return `data:${type};base64,${asset(url).toString("base64")}`;
  });

const tags = [readFileSync(join(here, "runtime.js"), "utf8"), ...scripts.map(inline)]
  .map((code) => `<script>${code.replace(/<\/script/g, "<\\/script")}</script>`)
  .join("\n");
html = html.replace("</body>", () => `${tags}\n</body>`);
html = html.replace("</head>", () => `<meta name="cerberus-version" content="${version}">\n</head>`);
if (!html.includes("/*SEED*/ null")) throw new Error("The page has nowhere to put the saved PCs.");

mkdirSync(dist, { recursive: true });
writeFileSync(join(dist, "cerberus-ui.html"), html);
let script = readFileSync(join(here, "Cerberus.js"), "utf8");
for (const [name, value] of [["VERSION", version], ["CHANNEL", channel]]) {
  const line = new RegExp(`^const ${name} = "[^"]*";$`, "m");
  if (!line.test(script)) throw new Error(`Cerberus.js has no ${name} line.`);
  script = script.replace(line, () => `const ${name} = "${value}";`);
}
writeFileSync(join(dist, "Cerberus.js"), script);
rmSync(web, { recursive: true, force: true });
console.log(`Built ${dist}: cerberus-ui.html is ${(html.length / 1e6).toFixed(1)} MB`);
