#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { findChrome, writeDesign, fontCSS } from "./design.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { theme: "auto", scale: "2", width: "0", bg: "", transparent: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) fail(`draw: missing value for ${flag}`);
      return argv[i];
    };
    switch (flag) {
      case "--input": opts.input = next(); break;
      case "--out": opts.out = next(); break;
      case "--theme": opts.theme = next(); break;
      case "--scale": opts.scale = next(); break;
      case "--width": opts.width = next(); break;
      case "--bg": opts.bg = next(); break;
      case "--show": opts.show = next(); break;
      case "--hide": opts.hide = next(); break;
      case "--transparent": opts.transparent = true; break;
      default: fail(`draw: unexpected renderer option ${flag}`);
    }
  }
  if (!opts.input) fail("draw: missing input path");
  if (!opts.out) fail("draw: missing output path");
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const inputExt = path.extname(opts.input).slice(1).toLowerCase();
const custom = ["board", "treemap", "table", "delegation", "tree", "kanban", "resources"].includes(inputExt);
const theme = opts.theme === "light" ? "light" : "dark";
const config = path.join(here, `config-${theme}.json`);
const puppeteer = path.join(here, "puppeteer-config.json");

const browserConfig = fs.existsSync(puppeteer) ? JSON.parse(fs.readFileSync(puppeteer, "utf8")) : {};
if (custom) {
  try {
    writeDesign(fs.readFileSync(opts.input, "utf8"), inputExt, opts, browserConfig);
  } catch (error) { fail("draw: " + error.message); }
  process.exit(0);
}
if (opts.show || opts.hide) fail("draw: component visibility is available for native layout modes");
const mmdcCandidates = [
  path.join(here, "node_modules", ".bin", "mmdc"),
  path.join(here, "..", "node_modules", ".bin", "mmdc"),
];
const mmdc = mmdcCandidates.find((candidate) => fs.existsSync(candidate));
if (!mmdc) fail("draw: mermaid renderer is not installed; run npm install in the agent-draw project");

if (!fs.existsSync(puppeteer)) fail("draw: missing puppeteer-config.json next to render.mjs");
const chrome = findChrome(browserConfig);
if (!chrome) fail("draw: Chrome not found; set PUPPETEER_EXECUTABLE_PATH");
const browserTemp = fs.mkdtempSync(path.join(os.tmpdir(), "agent-draw-chrome-"));
const resolvedPuppeteer = path.join(browserTemp, "puppeteer.json");
const resolvedTheme = path.join(browserTemp, "theme.json");
const themeConfig = JSON.parse(fs.readFileSync(config, "utf8"));
themeConfig.themeCSS = fontCSS + "\n" + (themeConfig.themeCSS || "");
fs.writeFileSync(resolvedTheme, JSON.stringify(themeConfig));
fs.writeFileSync(resolvedPuppeteer, JSON.stringify({ ...browserConfig, executablePath: chrome }));
process.on("exit", () => fs.rmSync(browserTemp, { recursive: true, force: true }));

fs.mkdirSync(path.dirname(opts.out), { recursive: true });

const background = opts.transparent
  ? "transparent"
  : opts.bg || (theme === "light" ? "#f5f5f6" : "#141414");

const args = [
  "-i", opts.input,
  "-o", opts.out,
  "-c", resolvedTheme,
  "-p", resolvedPuppeteer,
  "-t", "base",
  "-s", opts.scale,
  "-b", background,
  "--no-font-embed",
  "-q",
];
if (opts.width && opts.width !== "0") args.push("--size", opts.width);

const result = spawnSync(mmdc, args, { encoding: "utf8" });
if (result.error) fail(`draw: could not start mermaid renderer: ${result.error.message}`);
if (result.status !== 0) {
  const detail = (result.stderr || result.stdout || "").trim();
  fail(detail ? `draw: mermaid failed to render:\n${detail}` : "draw: mermaid failed to render");
}
if (!fs.existsSync(opts.out)) fail("draw: mermaid finished but wrote no output image");

function imageSize(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") {
    const head = fs.readFileSync(file).subarray(0, 24);
    if (head.length >= 24 && head.toString("ascii", 1, 4) === "PNG") {
      return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
    }
  }
  if (ext === ".svg") {
    const text = fs.readFileSync(file, "utf8").slice(0, 2000);
    const width = text.match(/<svg[^>]*\swidth="([0-9.]+)/);
    const height = text.match(/<svg[^>]*\sheight="([0-9.]+)/);
    if (width && height) {
      return { width: Number(width[1]), height: Number(height[1]) };
    }
  }
  return null;
}

const size = imageSize(opts.out);
if (size && size.height > 0 && size.width > size.height * 2) {
  const ratio = (size.width / size.height).toFixed(1);
  process.stderr.write(
    `hint: wide layout ${Math.round(size.width)}x${Math.round(size.height)} (${ratio}:1) — use direction: TB or --tall for a taller diagram\n`,
  );
}
