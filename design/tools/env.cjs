// Where the tools find a browser and the backend's programs, on any machine.
// Playwright: PLAYWRIGHT_DIR, else an installed playwright or playwright-core, else the copy npx left on the owner's
// Windows machine. The browser: CHROME_PATH, else that machine's bundled Chromium, else Playwright's own.
const path = require("path");
const fs = require("fs");

const local = process.env.LOCALAPPDATA || "";
const cached = local && path.join(local, "npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core");
const bundled = local && path.join(local, "ms-playwright/chromium-1248/chrome-win64/chrome.exe");

function playwright() {
  const tried = [];
  for (const name of [process.env.PLAYWRIGHT_DIR, "playwright", "playwright-core", cached].filter(Boolean)) {
    try {
      return require(name);
    } catch (e) {
      tried.push(name);
    }
  }
  throw new Error("No Playwright found (tried " + tried.join(", ") + "): install playwright or set PLAYWRIGHT_DIR to its folder");
}

/** The browser to launch; undefined lets Playwright use the one it installed itself */
const chrome = process.env.CHROME_PATH || (bundled && fs.existsSync(bundled) ? bundled : undefined);

const BACKEND = path.join(__dirname, "../../backend");
/** A program of the backend's virtual environment (python, rpjob) */
const venv = (name) => path.join(BACKEND, ".venv", process.platform === "win32" ? "Scripts/" + name + ".exe" : "bin/" + name);

module.exports = { chromium: playwright().chromium, chrome, BACKEND, venv };
