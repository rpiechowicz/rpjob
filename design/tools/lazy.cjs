// The offers list: its head stays put while the rows scroll, and more rows come by themselves. usage: node lazy.cjs <port> <out png>
const { chromium, chrome } = require("./env.cjs");
(async () => {
  const b = await chromium.launch({ executablePath: chrome });
  const p = await b.newPage({ viewport: { width: 1313, height: 855 } });
  await p.goto("http://localhost:" + process.argv[2] + "/"); await p.waitForTimeout(2500);
  const rows = () => p.locator(".o-row").count();
  const headTop = () => p.evaluate(() => Math.round(document.querySelector(".list-head").getBoundingClientRect().top));
  const before = [await rows(), await headTop()];
  for (let i = 0; i < 4; i++) { await p.evaluate(() => { const c = document.querySelector(".o-list"); c.scrollTop = c.scrollHeight; }); await p.waitForTimeout(700); }
  console.log("rows", before[0], "->", await rows(), "| head top", before[1], "->", await headTop(), "| page scroll", await p.evaluate(() => document.documentElement.scrollTop));
  await p.screenshot({ path: process.argv[3] });
  await b.close();
})();
