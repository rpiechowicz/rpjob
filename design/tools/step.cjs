// After nine "next" presses the open row must be inside the list column's window. usage: node step.cjs <port> <route> [presses]
// The sample account is opened first (/demo), as the app's places need one.
const path = require("path");
const { chromium } = require(path.join(process.env.LOCALAPPDATA, "npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core", "index.js"));
(async () => {
  const b = await chromium.launch({ executablePath: path.join(process.env.LOCALAPPDATA, "ms-playwright/chromium-1248/chrome-win64/chrome.exe") });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const base = "http://localhost:" + process.argv[2];
  await p.goto(base + "/demo"); await p.waitForURL((u) => u.pathname !== "/demo", { timeout: 30000 }); await p.waitForTimeout(600);
  await p.goto(base + process.argv[3]); await p.waitForTimeout(2500);
  for (let i = 0; i < +(process.argv[4] || 9); i++) { await p.click('[aria-label^="Następna"]'); await p.waitForTimeout(450); }
  await p.waitForTimeout(700);
  console.log(await p.evaluate(() => { const r = document.querySelector(".o-row.now").getBoundingClientRect(), c = document.querySelector(".a-work > :not(.a-sheet)").getBoundingClientRect(); return { rowTop: Math.round(r.top), rowBottom: Math.round(r.bottom), colTop: Math.round(c.top), colBottom: Math.round(c.bottom), inside: r.top >= c.top - 1 && r.bottom <= c.bottom + 1, page: document.documentElement.scrollTop }; }));
  await b.close();
})();
