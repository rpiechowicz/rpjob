// Screenshots and scroll measurements of the running app.
// usage: node shoot.cjs <port> <out dir> [--as=demo|nowe|nikt] name,/route,width,height ...
// The app's places need an account, so the sample one is opened first (/demo): --as=demo is a return after three days
// with applications under way (the default), --as=nowe the moment after the first search, --as=nikt nobody signed in.
const path = require("path");
const PW = path.join(process.env.LOCALAPPDATA, "npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core");
const CH = path.join(process.env.LOCALAPPDATA, "ms-playwright/chromium-1248/chrome-win64/chrome.exe");
const { chromium } = require(path.join(PW, "index.js"));
(async () => {
  const [port, out, ...rest] = process.argv.slice(2);
  const as = (rest.find((a) => a.startsWith("--as=")) || "--as=demo").slice(5);
  const jobs = rest.filter((a) => !a.startsWith("--as="));
  const b = await chromium.launch({ executablePath: CH, ignoreDefaultArgs: ["--hide-scrollbars"] }) /* scrollbars drawn, as in a real window */;
  // One context for all the pages: they share the account kept in the browser
  const ctx = await b.newContext();
  if (as !== "nikt") {
    const p = await ctx.newPage();
    // The sample account is made on the local server (it needs DEV_TOOLS=true): the page leaves /demo when it is ready
    await p.goto("http://localhost:" + port + "/demo" + (as === "nowe" ? "?stan=nowe" : "")); await p.waitForURL((u) => u.pathname !== "/demo", { timeout: 30000 }); await p.waitForTimeout(600);
    await p.close();
  }
  for (const [name, url, w, h] of jobs.map((a) => a.split(","))) {
    const p = await ctx.newPage();
    await p.setViewportSize({ width: +w, height: +h });
    const errs = []; p.on("pageerror", (e) => errs.push(e.message));
    await p.goto("http://localhost:" + port + url); await p.waitForTimeout(2800);
    const m = await p.evaluate(() => ({ at: location.pathname, page: document.documentElement.scrollHeight, vh: innerHeight, wide: document.documentElement.scrollWidth > innerWidth, cols: [...document.querySelectorAll(".a-work > *")].map((e) => Math.round(e.getBoundingClientRect().height) + "/" + e.scrollHeight) }));
    console.log(name, JSON.stringify(m), errs.slice(0, 2).join(" | "));
    await p.screenshot({ path: path.join(out, name + ".png") });
    await p.close();
  }
  await b.close();
})();
