// Local preview of a .dc.html artboard: a small stand-in for the canvas runtime (React 18, holes, sc-if, sc-for),
// then screenshots of the scenarios named on the command line.
// usage: node render.cjs <playwright-core dir> <chrome.exe> <file.dc.html> <out dir> <scenario> [<scenario> ...]
const path = require("path");
const fs = require("fs");
const [pwDir, exe, dcPath, outDir, ...wanted] = process.argv.slice(2);
const { chromium } = require(path.join(pwDir, "index.js"));

const RUNTIME = String.raw`
(function () {
  const src = window.__DC__;
  const doc = new DOMParser().parseFromString(src, "text/html");
  const xdc = doc.querySelector("x-dc");
  const helmet = xdc.querySelector("helmet");
  if (helmet) { [...helmet.children].forEach((n) => document.head.appendChild(document.importNode(n, true))); helmet.remove(); }
  const script = doc.querySelector("script[data-dc-script]");
  const EVENTS = { onclick: "onClick", ondragenter: "onDragEnter", ondragover: "onDragOver", ondragleave: "onDragLeave", ondrop: "onDrop", onkeydown: "onKeyDown", onchange: "onChange", onmousemove: "onMouseMove", onpointerenter: "onPointerEnter", onpointerleave: "onPointerLeave", onpointermove: "onPointerMove", onmouseenter: "onMouseEnter", onmouseleave: "onMouseLeave" };
  const lookup = (p, scope) => {
    p = p.trim();
    if (p === "true") return true;
    if (p === "false") return false;
    if (/^-?\d+(\.\d+)?$/.test(p)) return Number(p);
    return p.split(".").reduce((o, k) => (o == null ? undefined : o[k]), scope);
  };
  const interp = (s, scope) => {
    const whole = s.match(/^\s*\{\{([^}]+)\}\}\s*$/);
    if (whole) return lookup(whole[1], scope);
    return s.replace(/\{\{([^}]+)\}\}/g, (_, p) => { const v = lookup(p, scope); return v == null ? "" : String(v); });
  };
  const styleObj = (css) => {
    const o = {};
    css.split(";").forEach((d) => {
      const i = d.indexOf(":");
      if (i < 0) return;
      const k = d.slice(0, i).trim(), v = d.slice(i + 1).trim();
      if (!k) return;
      o[k.startsWith("--") ? k : k.replace(/^-webkit-/, "Webkit-").replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
    });
    return o;
  };
  const kids = (node, scope) => [...node.childNodes].map((c, i) => conv(c, scope, i)).filter((x) => x !== null && x !== undefined && x !== false);
  function conv(node, scope, key) {
    if (node.nodeType === 3) {
      const t = node.nodeValue;
      if (/^\s*$/.test(t) && t.includes("\n")) return null;
      const v = interp(t, scope);
      return v == null ? null : String(v);
    }
    if (node.nodeType !== 1) return null;
    const tag = node.tagName.toLowerCase();
    if (tag === "sc-if") return lookup((node.getAttribute("value") || "").replace(/[{}]/g, ""), scope) ? React.createElement(React.Fragment, { key }, ...kids(node, scope)) : null;
    if (tag === "sc-for") {
      const list = lookup((node.getAttribute("list") || "").replace(/[{}]/g, ""), scope) || [];
      const as = node.getAttribute("as") || "item";
      return React.createElement(React.Fragment, { key }, ...list.map((item, i) => React.createElement(React.Fragment, { key: i }, ...kids(node, Object.assign({}, scope, { [as]: item, $index: i })))));
    }
    const props = { key };
    for (const a of node.attributes) {
      let name = a.name;
      if (name.startsWith("hint-")) continue;
      const val = interp(a.value, scope);
      if (EVENTS[name]) { props[EVENTS[name]] = val; continue; }
      if (name === "class") name = "className";
      else if (name === "for") name = "htmlFor";
      else if (name === "style") { props.style = styleObj(String(val)); continue; }
      else if (name.includes("-") && !name.startsWith("aria-") && !name.startsWith("data-")) name = name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      props[name] = val === "" && ["disabled", "hidden"].includes(name) ? true : val;
    }
    return React.createElement(node.tagName.includes("-") ? tag : node.localName, props, ...kids(node, scope));
  }
  class DCLogic extends React.Component {
    render() { return React.createElement(React.Fragment, null, ...kids(xdc, this.renderVals())); }
  }
  const Component = new Function("DCLogic", "React", script.textContent + "\nreturn Component;")(DCLogic, React);
  window.__errors = [];
  window.addEventListener("error", (e) => window.__errors.push(String(e.message)));
  ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(Component, window.__PROPS__ || {}));
})();
`;

const dc = fs.readFileSync(dcPath, "utf8");
// Support files the board loads by a relative path (a data file beside it): inlined here, since the preview has no base URL
const extra = [...dc.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]).filter((s) => !/support\.js$/.test(s))
  .map((s) => "<script>" + fs.readFileSync(path.join(path.dirname(dcPath), s), "utf8").replace(/<\/script/g, "<\\/script") + "</script>").join("\n");
const pageHtml = (props) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script src="https://unpkg.com/react@18.3.1/umd/react.production.min.js"></script>
<script src="https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js"></script>
${extra}
</head><body><div id="root"></div>
<script>window.__DC__ = ${JSON.stringify(dc).replace(/</g, "\\u003c")}; window.__PROPS__ = ${JSON.stringify(props)};</script>
<script>${RUNTIME}</script></body></html>`;

// name: [viewport w, h, props, wait ms, full page, extra]
const SCENARIOS = {
  desktop: { w: 1440, h: 900, props: {}, wait: 3200, full: true, tall: true },
  desktopdone: { w: 1440, h: 900, props: { stan: "gotowe" }, wait: 3200, full: true, tall: true },
  fold900: { w: 1440, h: 900, props: {}, wait: 2300, full: false },
  fold780: { w: 1440, h: 780, props: {}, wait: 2300, full: false },
  entrance: { w: 1440, h: 900, props: {}, wait: 420, full: false },
  rotate: { w: 1440, h: 900, props: {}, wait: 2300, full: false, burst: true },
  hover: { w: 1440, h: 900, props: {}, wait: 2300, full: false, hover: ".w-drop" },
  over: { w: 1440, h: 900, props: { stan: "przeciąganie" }, wait: 2300, full: false },
  busy: { w: 1440, h: 900, props: { stan: "wgrywanie" }, wait: 2300, full: false },
  done: { w: 1440, h: 900, props: { stan: "gotowe" }, wait: 2300, full: false },
  error: { w: 1440, h: 900, props: { stan: "błąd" }, wait: 2300, full: false },
  flow: { w: 1440, h: 900, props: {}, wait: 2300, full: false, click: ".w-drop" },
  w1280: { w: 1280, h: 800, props: {}, wait: 2300, full: true },
  w1024: { w: 1024, h: 768, props: {}, wait: 2300, full: true },
  tablet: { w: 768, h: 1024, props: {}, wait: 2300, full: true },
  phone: { w: 390, h: 844, props: {}, wait: 2300, full: true },
  phonedone: { w: 390, h: 844, props: { stan: "gotowe" }, wait: 2300, full: true },
  small: { w: 340, h: 700, props: {}, wait: 2300, full: true },
  geo: { w: 1440, h: 900, props: {}, wait: 1500, full: false, geo: true },
  q_fold: { w: 1440, h: 900, props: {}, wait: 1800 },
  q_full: { w: 1440, h: 900, vh: 1400, props: {}, wait: 1800, full: true },
  q_p1: { w: 1440, h: 900, vh: 1400, props: { wiersz: "Stanowisko" }, wait: 1800, clip: { x: 100, y: 320, width: 1240, height: 760 } },
  q_p2: { w: 1440, h: 900, vh: 1400, props: { wiersz: "Poziom" }, wait: 1800, clip: { x: 660, y: 320, width: 700, height: 520 } },
  q_p3: { w: 1440, h: 900, vh: 1400, props: { wiersz: "Gdzie" }, wait: 1800, clip: { x: 660, y: 320, width: 700, height: 520 } },
  q_p4: { w: 1440, h: 900, vh: 1400, props: { wiersz: "Stawka" }, wait: 1800, clip: { x: 660, y: 320, width: 700, height: 640 } },
  q_p5: { w: 1440, h: 900, vh: 1400, props: { wiersz: "Umowa" }, wait: 1800, clip: { x: 660, y: 320, width: 700, height: 420 } },
  q_p6: { w: 1440, h: 900, vh: 1400, props: { wiersz: "Nie chcę" }, wait: 1800, clip: { x: 660, y: 320, width: 700, height: 460 } },
  q_zoom: { w: 1440, h: 900, vh: 1400, props: {}, wait: 1800, scale: 2, clip: { x: 100, y: 320, width: 620, height: 720 } },
  q_change: { w: 1440, h: 900, props: { wiersz: "Poziom" }, wait: 1800, click2: ".q-opt:nth-child(2)", frames: [120, 320, 900], clip: { x: 100, y: 150, width: 1240, height: 720 } },
  q_phone: { w: 390, h: 844, props: {}, wait: 1800, full: true },
  q_zpane: { w: 1440, h: 900, vh: 1400, props: {}, wait: 1800, scale: 2, clip: { x: 690, y: 340, width: 660, height: 520 } },
  q_zpane_all: { w: 1440, h: 900, vh: 1400, props: {}, wait: 1800, scale: 2, click2: ".q-seg button:nth-child(2)", clip: { x: 690, y: 340, width: 660, height: 520 } },
  q_zpane_one: { w: 1440, h: 900, vh: 1400, props: {}, wait: 1800, scale: 2, click2: ".q-chip.on", clip: { x: 690, y: 340, width: 660, height: 520 } },
  q_zpane_more: { w: 1440, h: 900, vh: 1400, props: {}, wait: 1800, scale: 2, clicks: [".q-chip:not(.on)", ".q-chip:not(.on)", ".q-chip:not(.on)", ".q-chip:not(.on)"], clip: { x: 690, y: 340, width: 660, height: 560 } },
  q_zpane_hover: { w: 1440, h: 900, vh: 1400, props: {}, wait: 1800, scale: 2, hover: ".q-seg button:nth-child(2)", clip: { x: 690, y: 340, width: 660, height: 520 } },
  q_zpane_focus: { w: 1440, h: 900, vh: 1400, props: {}, wait: 1800, scale: 2, focus: ".q-seg button:nth-child(2)", clip: { x: 690, y: 340, width: 660, height: 520 } },
  q_lang: { w: 1440, h: 900, vh: 1400, props: { wiersz: "Język" }, wait: 1800, clip: { x: 100, y: 320, width: 1240, height: 860 } },
  q_zlang: { w: 1440, h: 900, vh: 1400, props: { wiersz: "Język" }, wait: 1800, scale: 2, clip: { x: 690, y: 340, width: 660, height: 560 } },
  q_zlang_b2: { w: 1440, h: 900, vh: 1400, props: { wiersz: "Język" }, wait: 1800, scale: 2, clicks: [".q-lang:nth-child(2) .q-lv button:nth-child(3)", ".q-lang:nth-child(3) .q-lgb"], clip: { x: 100, y: 150, width: 1240, height: 760 } },
  q_zwhere: { w: 1440, h: 900, vh: 1400, props: { wiersz: "Gdzie" }, wait: 1800, scale: 2, clip: { x: 690, y: 340, width: 660, height: 560 } },
  q_lang_phone: { w: 390, h: 844, props: { wiersz: "Język" }, wait: 1800, full: true },
  q_lang_320: { w: 320, h: 700, props: { wiersz: "Język" }, wait: 1800, full: true },
  q_spec: { w: 3280, h: 1400, vh: 1400, props: {}, wait: 1800, full: true },
  q_spec_h: { w: 3280, h: 600, vh: 600, props: {}, wait: 1500 },
  q_h: { w: 1440, h: 600, vh: 600, props: {}, wait: 1500 },
  q_zst3: { w: 1440, h: 900, vh: 1400, props: { wiersz: "Poziom" }, wait: 1800, scale: 2, clip: { x: 100, y: 320, width: 1260, height: 800 } },
  q_zwalk: { w: 1440, h: 900, vh: 1400, props: {}, wait: 1800, scale: 2, clicks: [".q-row.todo", ".q-row.todo", ".q-row.todo:nth-of-type(1)"], clip: { x: 100, y: 320, width: 1260, height: 800 } },
  q_zhov: { w: 1440, h: 900, vh: 1400, props: {}, wait: 1800, scale: 2, hover: "li:nth-child(4) .q-row", clip: { x: 100, y: 320, width: 620, height: 520 } },
  w_fold: { w: 1440, h: 900, props: {}, wait: 1800 },
  w_full: { w: 1440, h: 900, vh: 600, props: {}, wait: 1800, full: true },
  w_step2: { w: 1440, h: 900, vh: 1300, props: {}, wait: 1800, clicks: [".w-b1"], full: true },
  w_roll: { w: 1440, h: 900, props: {}, wait: 1800, click2: ".w-b1", frames: [1900, 2000, 2150, 2500], clip: { x: 220, y: 160, width: 1000, height: 120 } },
  w_end: { w: 1440, h: 900, vh: 1300, props: {}, wait: 1800, clicks: [".w-b1", ".w-b1", ".w-b1", ".w-b1", ".w-b1", ".w-b1", ".w-b1"], full: true },
  w_pay: { w: 1440, h: 900, vh: 1300, props: { wiersz: "Stawka" }, wait: 1800, clicks: [".q-chip:nth-of-type(2)"], scale: 2, clip: { x: 100, y: 320, width: 1260, height: 700 } },
  w_lang: { w: 1440, h: 900, vh: 1300, props: { wiersz: "Język" }, wait: 1800, clicks: [".q-pane .q-chip"], scale: 2, clip: { x: 100, y: 320, width: 1260, height: 700 } },
  w_ex: { w: 1440, h: 900, vh: 1300, props: { wiersz: "Nie chcę" }, wait: 1800, clicks: [".q-chip.no", ".q-chip.no:not(.on)"], scale: 2, clip: { x: 100, y: 320, width: 1260, height: 700 } },
  w_role: { w: 1440, h: 900, vh: 1300, props: { wiersz: "Stanowisko" }, wait: 1800, scale: 2, clip: { x: 100, y: 320, width: 1260, height: 760 } },
  w_where: { w: 1440, h: 900, vh: 1300, props: { wiersz: "Gdzie" }, wait: 1800, scale: 2, clip: { x: 100, y: 320, width: 1260, height: 700 } },
  w_tech: { w: 1440, h: 900, vh: 1300, props: {}, wait: 1800, scale: 2, clip: { x: 100, y: 320, width: 1260, height: 760 } },
  w_phone: { w: 390, h: 844, props: {}, wait: 1800, full: true },
  w_phone_lang: { w: 390, h: 844, props: { wiersz: "Język" }, wait: 1800, full: true },
  w_tab: { w: 1000, h: 900, vh: 700, props: {}, wait: 1800, full: true },
  w_spec_h: { w: 3280, h: 600, vh: 600, props: {}, wait: 1500 },
  w_spec_l: { w: 3280, h: 1200, vh: 1200, props: {}, wait: 1800, clip: { x: 0, y: 0, width: 1700, height: 1200 } },
  w_spec_r: { w: 3280, h: 1200, vh: 1200, props: {}, wait: 1800, clip: { x: 1580, y: 0, width: 1700, height: 1200 } },
  // Phone audit, 390 x 844 and 320 x 640, every board and state
  pm_idle: { w: 390, h: 844, strip: true, props: {}, wait: 2600, stripWait: 1600 },
  pm_done: { w: 390, h: 844, strip: true, props: { stan: "gotowe" }, wait: 2600, stripWait: 1600 },
  pm_busy: { w: 390, h: 844, strip: true, props: { stan: "wgrywanie" }, wait: 2600, max: 1 },
  pm_err: { w: 390, h: 844, strip: true, props: { stan: "błąd" }, wait: 2600, max: 1 },
  pm_320: { w: 320, h: 640, strip: true, props: {}, wait: 2600, stripWait: 1600 },
  pm_320done: { w: 320, h: 640, strip: true, props: { stan: "gotowe" }, wait: 2600, stripWait: 1600, max: 2 },
  pa_read: { w: 390, h: 844, strip: true, props: { stan: "czytanie" }, wait: 2000 },
  pa_res: { w: 390, h: 844, strip: true, props: { stan: "wynik" }, wait: 2000, max: 8 },
  pa_open: { w: 390, h: 844, strip: true, props: { stan: "wynik" }, wait: 2000, clicks: [".a-open", ".a-more"], max: 8 },
  pa_320: { w: 320, h: 640, strip: true, props: { stan: "wynik" }, wait: 2000, max: 8 },
  pw_0: { w: 390, h: 844, strip: true, props: {}, wait: 2000 },
  pw_1: { w: 390, h: 844, strip: true, props: { wiersz: "Stanowisko" }, wait: 2000 },
  pw_2: { w: 390, h: 844, strip: true, props: { wiersz: "Poziom" }, wait: 2000 },
  pw_3: { w: 390, h: 844, strip: true, props: { wiersz: "Gdzie" }, wait: 2000 },
  pw_4: { w: 390, h: 844, strip: true, props: { wiersz: "Stawka" }, wait: 2000, clicks: [".q-pane .q-chip:nth-of-type(2)"] },
  pw_5: { w: 390, h: 844, strip: true, props: { wiersz: "Umowa" }, wait: 2000 },
  pw_6: { w: 390, h: 844, strip: true, props: { wiersz: "Język" }, wait: 2000, clicks: [".q-pane .q-chip"] },
  pw_7: { w: 390, h: 844, strip: true, props: { wiersz: "Nie chcę" }, wait: 2000, clicks: [".q-chip.no", ".q-chip.no:not(.on)"] },
  pw_320: { w: 320, h: 640, strip: true, props: {}, wait: 2000 },
  pw_320l: { w: 320, h: 640, strip: true, props: { wiersz: "Język" }, wait: 2000 },
  // Tablet, 768 x 1024
  tm: { w: 768, h: 1024, strip: true, props: {}, wait: 2600, stripWait: 1600, sheetScale: 1 },
  ta: { w: 768, h: 1024, strip: true, props: { stan: "wynik" }, wait: 2000, sheetScale: 1, max: 4 },
  tw: { w: 768, h: 1024, strip: true, props: {}, wait: 2000, sheetScale: 1 },
  // Scripted walks: does each board do what it shows
  f_main: { w: 1440, h: 900, props: {}, wait: 2600, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.trim() : null; }, sel);
    say((await page.locator(".w-drop").count()) === 1, "empty sheet is one button");
    await page.click(".w-drop");
    await page.waitForTimeout(350);
    say(/Wgrywam/.test(await t(".w-sw") || ""), "upload shows progress: " + ((await t(".w-sw")) || "").slice(0, 40));
    await page.waitForTimeout(2200);
    say((await page.locator('a[href="Analiza.dc.html"]').count()) === 1, "done sheet links to Analiza");
    say(/CV wgrane/.test(await t(".w-steps") || ""), "step 01 says CV wgrane");
    say(/następny krok/.test(await t(".w-steps") || ""), "step 02 says następny krok");
    await page.click(".w-tx");
    await page.waitForTimeout(300);
    say(/Wgrywam|Czytam/.test(await t(".w-sw") || ""), "Zmień plik starts the upload again");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll");
  } },
  f_analiza: { w: 1440, h: 900, props: {}, wait: 800, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.trim() : null; }, sel);
    say(/Czytam CV/.test(await t("section[aria-label='Odczyt CV']") || ""), "starts by reading");
    await page.waitForTimeout(6600);
    say(/Przeczytane/.test(await t("section[aria-label='Odczyt CV']") || ""), "reading ends");
    say((await t(".w-rt .w-sr")) === "Senior Fullstack Developer", "the pill lands on the CV's role: " + (await t(".w-rt .w-sr")));
    const picked = () => page.locator(".a-tg.on").count();
    say((await picked()) === 2, "two technologies picked at the start");
    const tgs = page.locator(".a-tg");
    for (let i = 2; i < 8; i++) { await tgs.nth(i).click({ force: true }); await page.waitForTimeout(60); }
    say((await picked()) === 6, "picking stops at six: " + (await picked()));
    say(/6 z 6/.test(await t("[aria-labelledby='a-h-tech']") || ""), "counter says 6 z 6");
    await tgs.nth(0).click(); await page.waitForTimeout(80);
    say((await picked()) === 5, "a pick can be taken back");
    await page.click(".a-open"); await page.waitForTimeout(500);
    say((await page.locator(".a-open[aria-expanded='true']").count()) === 1, "a row opens its evidence");
    await page.click(".a-more"); await page.waitForTimeout(400);
    say((await page.locator(".a-item").count()) === 20, "all 20 technologies shown: " + (await page.locator(".a-item").count()));
    await page.click(".a-swb"); await page.waitForTimeout(200);
    say((await page.locator(".a-swb[aria-checked='true']").count()) === 1, "Vue.js switch turns on");
    const foot = await t(".a-foot");
    say(/Szukasz w:/.test(foot || "") && !/React,/.test((foot || "").split("Szukasz w:")[1].slice(0, 8)) , "foot lists the picks: " + (foot || "").replace(/\s+/g, " ").slice(0, 90));
    say((await page.locator('a[href="Wymagania.dc.html"]').count()) === 1, "CTA links to Wymagania");
    await page.click("text=Powtórz"); await page.waitForTimeout(600);
    say(/Czytam CV/.test(await t("section[aria-label='Odczyt CV']") || ""), "Powtórz reads again");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll");
  } },
  f_wymagania: { w: 1440, h: 900, props: {}, wait: 1500, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.replace(/\s+/g, " ").trim() : null; }, sel);
    const cta = () => t(".w-b1");
    say((await cta()) === "Dalej: Stanowisko", "CTA starts as: " + (await cta()));
    say((await t(".w-rt .w-sr")) === "w czym", "title asks: " + (await t(".w-rt .w-sr")));
    await page.click(".q-chip:not(.on)"); await page.waitForTimeout(200);
    say(/React lub TypeScript lub Node\.js/.test(await t(".q-row.now") || ""), "adding a technology writes it on the sheet: " + (await t(".q-row.now")));
    say(!/z CV/.test(await t(".q-row.now") || ""), "the z CV tag goes once the line differs from the CV");
    await page.click(".q-seg button:nth-child(2)"); await page.waitForTimeout(150);
    say(/React i TypeScript i Node\.js/.test(await t(".q-row.now") || ""), "wszystkie naraz joins with i");
    await page.fill("#q-tech", "ang"); await page.waitForTimeout(200);
    say(/Angular/.test(await t(".q-pane") || ""), "typing suggests from the dictionary");
    await page.fill("#q-tech", "zzz"); await page.waitForTimeout(200);
    say(/Nie mamy takiej/.test(await t(".q-pane") || ""), "an unknown name says so");
    await page.fill("#q-tech", "");
    for (const want of ["jako kto", "na jakim poziomie", "gdzie", "za ile", "na jakiej umowie", "w jakim języku", "z czym nie"]) {
      await page.click(".w-b1"); await page.waitForTimeout(450);
      const got = await t(".w-rt .w-sr");
      if (got !== want) say(false, "title should ask " + want + ", asks " + got);
    }
    say((await cta()) === "Szukaj ofert", "after eight points the CTA is: " + (await cta()));
    say((await page.locator(".q-row.done").count()) === 7 && (await page.locator(".q-row.now").count()) === 1, "seven lines ticked, one current");
    say(/Wszystkie punkty przejrzane/.test(await t(".a-sheet") || ""), "the sheet says all were seen");
    await page.click(".q-chip.no"); await page.waitForTimeout(150);
    say(/Java/.test(await t(".q-row.now") || ""), "an exclusion lands on the sheet: " + (await t(".q-row.now")));
    await page.click("li:nth-child(5) .q-row"); await page.waitForTimeout(450);
    say(/Stawka/.test(await t(".q-pane h2") || ""), "a line of the sheet opens its editor");
    await page.click("[aria-label='Więcej o tysiąc']"); await page.click("[aria-label='Więcej o tysiąc']"); await page.waitForTimeout(150);
    say(/od 2 000 zł/.test(await t(".q-row.now") || ""), "the stepper sets the pay: " + (await t(".q-row.now")));
    say((await page.locator(".q-pane .q-opt").count()) === 1, "with a minimum set, the no-pay tick appears");
    await page.click("li:nth-child(7) .q-row"); await page.waitForTimeout(450);
    await page.click(".q-x"); await page.waitForTimeout(250);
    say(/angielski C1/.test(await t(".q-row.now") || "") && !/polski/.test(await t(".q-row.now") || ""), "removing a language: " + (await t(".q-row.now")));
    await page.click(".q-lang .q-lv button:nth-child(3)"); await page.waitForTimeout(150);
    say(/angielski B2/.test(await t(".q-row.now") || ""), "changing a level: " + (await t(".q-row.now")));
    say((await cta()) === "Szukaj ofert", "going back to a line keeps the search ready");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll");
  } },
  f_wym_phone: { w: 390, h: 844, strip: true, max: 1, props: {}, wait: 1500, run: async (page, say) => {
    const top = () => page.evaluate(() => Math.round(document.querySelector(".q-col").getBoundingClientRect().top));
    await page.evaluate(() => window.scrollTo(0, 900)); await page.waitForTimeout(200);
    say((await top()) < 0, "scrolled past the editor's head: " + (await top()));
    await page.click(".w-b1"); await page.waitForTimeout(1100);
    const after = await top();
    say(after >= 8 && after <= 40, "after Dalej the editor's head is back in view: " + after);
    say((await page.locator(".q-prog li.done").count()) === 1 && (await page.locator(".q-prog li.now").count()) === 1, "progress: one done, one current");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll at 390");
  } },
  f_overflow: { w: 320, h: 640, strip: true, max: 1, props: {}, wait: 1500, run: async (page, say) => {
    const wide = await page.evaluate(() => { const vw = window.innerWidth; return [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > vw + 1 || r.left < -1) && !e.closest(".w-aur,.w-dots,.a-sin,.w-sr") && getComputedStyle(e).position !== "fixed"; }).slice(0, 6).map((e) => e.tagName + "." + String(e.className).slice(0, 30) + " " + Math.round(e.getBoundingClientRect().right)); });
    say(wide.length === 0, "nothing sticks out at 320: " + JSON.stringify(wide));
  } },
  w_anim: { w: 1440, h: 900, props: {}, wait: 1800, framesClick: ".w-b1", frames: [60, 150, 260, 420, 800], clip: { x: 100, y: 150, width: 1240, height: 560 } },
  w_anim_back: { w: 1440, h: 900, props: { wiersz: "Poziom" }, wait: 1800, framesClick: ".f-bk", frames: [60, 150, 260, 800], clip: { x: 100, y: 150, width: 1240, height: 560 } },
  w_anim_add: { w: 1440, h: 900, props: {}, wait: 1800, framesClick: ".q-chip:not(.on)", frames: [50, 130, 260, 700], clip: { x: 100, y: 340, width: 1240, height: 300 } },
  h_any: { w: 1440, h: 600, vh: 600, props: {}, wait: 2600 },
  h_wynik: { w: 1440, h: 600, vh: 600, props: { stan: "wynik" }, wait: 1800 },
  d_main: { w: 1440, h: 900, vh: 1200, props: {}, wait: 3600, full: true },
  d_main_done: { w: 1440, h: 900, vh: 1200, props: { stan: "gotowe" }, wait: 3600, full: true },
  d_wym: { w: 1440, h: 900, vh: 1200, props: {}, wait: 1800, full: true },
  hp_any: { w: 390, h: 600, vh: 600, props: {}, wait: 2600 },
  hp_wynik: { w: 390, h: 600, vh: 600, props: { stan: "wynik" }, wait: 1800 },
  z_run: { w: 1440, h: 900, vh: 1100, props: {}, wait: 0, frames: [800, 1500, 2100, 2700, 3700, 6600, 8000, 8500, 9000, 10300], clip: { x: 100, y: 150, width: 1240, height: 880 } },
  z_mid: { w: 1440, h: 900, vh: 1260, props: { stan: "w trakcie" }, wait: 1500, full: true },
  z_done: { w: 1440, h: 900, vh: 1260, props: { stan: "gotowe" }, wait: 1500, full: true },
  z_zdone: { w: 1440, h: 900, vh: 1260, props: { stan: "gotowe" }, wait: 1500, scale: 2, clip: { x: 660, y: 340, width: 720, height: 780 } },
  z_zmid: { w: 1440, h: 900, vh: 1260, props: { stan: "w trakcie" }, wait: 1500, scale: 2, clip: { x: 660, y: 340, width: 720, height: 640 } },
  z_h: { w: 1440, h: 600, vh: 600, props: { stan: "gotowe" }, wait: 1500 },
  z_hp: { w: 390, h: 600, vh: 600, props: { stan: "gotowe" }, wait: 1500 },
  pz_done: { w: 390, h: 844, strip: true, props: { stan: "gotowe" }, wait: 1500 },
  pz_mid: { w: 390, h: 844, strip: true, props: { stan: "w trakcie" }, wait: 1500 },
  pz_320: { w: 320, h: 640, strip: true, props: { stan: "gotowe" }, wait: 1500 },
  tz: { w: 768, h: 1024, strip: true, props: { stan: "gotowe" }, wait: 1500, sheetScale: 1 },
  z_hmid: { w: 1440, h: 600, vh: 600, props: { stan: "w trakcie" }, wait: 1500 },
  f_szukanie: { w: 1440, h: 900, props: {}, wait: 600, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.replace(/\s+/g, " ").trim() : null; }, sel);
    say(/Przeglądamy/.test(await t("h1") || ""), "starts by going through the adverts: " + (await t("h1")));
    say((await page.locator(".is-busy .s-cta[aria-disabled=true]").count()) === 1, "while it runs the button is an outline that cannot be pressed");
    await page.waitForTimeout(5200);
    say(/Zostaj/.test(await t("h1") || ""), "mid-run the title counts what is left: " + (await t("h1")));
    say((await page.locator(".s-row.done").count()) >= 2 && (await page.locator(".s-row.now").count()) === 1, "lines of the sheet are ticked as it goes");
    await page.waitForTimeout(11600);
    say((await t(".w-rt .w-sr")) === "82 oferty" && /Dla Ciebie mamy/.test(await t("h1") || ""), "it ends on: " + (await t("h1")));
    say((await page.locator(".s-row.done").count()) === 9, "the source and all eight lines ticked");
    say(/82 ?oferty pasują/.test(await t(".a-sheet") || "") && /38 firm/.test(await t(".a-sheet") || ""), "the sheet sums up");
    say((await page.locator(".is-done .s-cta[aria-disabled=false]").count()) === 1, "the button turns into Zobacz 82 oferty");
    const lit = await page.evaluate(() => { const c = document.querySelector("canvas"), g = c.getContext("2d"), d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 200 && d[i + 3] > 200) n++; return n; });
    say(lit > 500, "the field is drawn (bright pixels: " + lit + ")");
    await page.click("text=Szukaj jeszcze raz"); await page.waitForTimeout(900);
    say(/Przeglądamy/.test(await t("h1") || "") && (await page.locator(".is-busy").count()) === 1, "Szukaj jeszcze raz runs it again");
    await page.waitForTimeout(1500); await page.click("text=Pomiń"); await page.waitForTimeout(1500);
    say((await page.locator(".is-done").count()) === 1 && (await page.locator(".s-row.done").count()) === 9, "Pomiń goes straight to the result");
    say((await page.locator('a[href="Wymagania.dc.html"]').count()) === 1, "the way back leads to Wymagania");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll");
  } },
  z_a: { w: 1440, h: 900, vh: 1100, props: {}, wait: 0, frames: [3080, 3260, 3380, 3480, 3640], clip: { x: 100, y: 150, width: 1240, height: 480 } },
  z_b: { w: 1440, h: 900, vh: 1260, props: {}, wait: 0, frames: [9700, 10350, 11000, 11900, 12350, 12700, 13100, 13700], clip: { x: 100, y: 150, width: 1240, height: 1080 } },
  pz_b: { w: 390, h: 844, props: {}, wait: 0, frames: [11900, 12350, 12700, 13100, 13800], clip: { x: 0, y: 0, width: 390, height: 844 } },
  z_btn: { w: 1440, h: 900, vh: 900, props: {}, wait: 0, frames: [1500, 2300, 3100, 3900, 4700, 11900, 12250, 12600, 13400, 14600], scale: 3, clip: { x: 1060, y: 812, width: 320, height: 76 } },
  z_btnmid: { w: 1440, h: 900, vh: 900, props: { stan: "w trakcie" }, wait: 1200, scale: 3, clip: { x: 1040, y: 800, width: 340, height: 100 } },
  m_busy: { w: 1440, h: 900, props: { stan: "wgrywanie" }, wait: 0, frames: [1900, 2500, 3200, 3900], scale: 2, clip: { x: 520, y: 340, width: 400, height: 460 } },
  a_shiny: { w: 1440, h: 900, props: { stan: "czytanie" }, wait: 0, frames: [1500, 2100, 2600], scale: 2, clip: { x: 660, y: 350, width: 700, height: 70 } },
  o_fold: { w: 1440, h: 900, props: {}, wait: 2200 },
  o_full: { w: 1440, h: 900, vh: 1700, props: {}, wait: 2200, full: true },
  o_h: { w: 1440, h: 600, vh: 600, props: {}, wait: 2200 },
  o_hp: { w: 390, h: 600, vh: 600, props: {}, wait: 2200 },
  po_list: { w: 390, h: 844, strip: true, props: {}, wait: 2200 },
  po_open: { w: 390, h: 844, strip: true, props: {}, wait: 2200, clicks: ["li:nth-of-type(5) .o-row"], max: 6, per: 6 },
  po_320: { w: 320, h: 640, strip: true, props: {}, wait: 2200, max: 3 },
  to_list: { w: 768, h: 1024, strip: true, props: {}, wait: 2200, sheetScale: 1, max: 2 },
  o_pick: { w: 1440, h: 900, vh: 1700, props: {}, wait: 2200, clicks: ["li:nth-of-type(6) .o-row", ".o-why"], clip: { x: 0, y: 0, width: 1440, height: 1700 } },
  o_sheet2: { w: 1440, h: 900, vh: 2600, props: {}, wait: 2200, clicks: ["li:nth-of-type(6) .o-row", ".o-why"], scale: 1, clip: { x: 100, y: 340, width: 560, height: 1250 } },
  o_dbg: { w: 1440, h: 900, props: {}, wait: 2200, run: async (page, say) => {
    const probe = () => page.evaluate(() => { const d = document.querySelector(".o-doc"), c = getComputedStyle(d); return { cls: d.className, op: c.opacity, anim: c.animationName, tr: c.transform, title: document.querySelector(".o-title").textContent.slice(0, 30), root: document.querySelector("#root > div").className }; });
    say(true, "start " + JSON.stringify(await probe()));
    await page.click("li:nth-of-type(5) .o-row");
    for (const ms of [60, 200, 400, 900]) { await page.waitForTimeout(ms); say(true, "+" + ms + " " + JSON.stringify(await probe())); }
    await page.click(".o-why"); await page.waitForTimeout(700);
    say(true, "after fold " + JSON.stringify(await probe()));
  } },
  f_oferty: { w: 1440, h: 900, props: {}, wait: 2200, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.replace(/\s+/g, " ").trim() : null; }, sel);
    const rows = () => page.locator(".o-row").count();
    const mark = () => page.evaluate(() => { const m = document.querySelector(".o-mark"), n = document.querySelector(".o-row.now"); return m && n ? Math.round(m.getBoundingClientRect().top - n.getBoundingClientRect().top) : null; });
    say((await rows()) === 8, "eight rows at the start: " + (await rows()));
    say((await page.locator(".a-steps").count()) === 0 && (await t(".o-nv [aria-current=page]")) === "Oferty" && (await page.locator(".o-nv a").count()) === 4, "no onboarding steps; the header has the app's navigation");
    say((await page.locator(".o-row.seen").count()) === 0, "nothing is read yet on a first visit");
    say((await t(".w-rt .w-sr")) === "82 oferty", "title counts: " + (await t(".w-rt .w-sr")));
    say(/Full-Stack Engineer/.test(await t(".o-title") || "") && (await t(".o-tag")) === "10", "the best offer is open with its score: " + (await t(".o-title")) + " / " + (await t(".o-tag")));
    say(Math.abs((await mark()) - 6) <= 1, "the highlight sits on the open row, clear of its hairline: " + (await mark()));
    await page.click("li:nth-of-type(6) .o-row"); await page.waitForTimeout(900);
    say(/Nodejs Engineer/.test(await t(".o-title") || "") && (await t(".o-tag")) === "8,5", "another row opens its offer: " + (await t(".o-title")) + " / " + (await t(".o-tag")));
    say(Math.abs((await mark()) - 6) <= 1, "the highlight followed: " + (await mark()));
    say(/masz 9 z 10/.test(await t(".a-sheet") || "") && (await page.locator(".a-sheet .tk.m").count()) === 1, "its technologies show what the CV lacks");
    say(/Oferta 4 z 82/.test(await t(".a-foot") || ""), "the foot names it: " + (await t(".o-cur .n")));
    await page.click(".o-why"); await page.waitForTimeout(500);
    say((await page.locator(".o-why[aria-expanded=true]").count()) === 1 && /4,5 \/ 5/.test(await t(".a-fold2") || ""), "the score's reasons unfold");
    const href = await page.getAttribute(".o-go", "href");
    say(/^https:\/\/nofluffjobs\.com\/pl\/job\//.test(href || ""), "Aplikuj leads to the advert: " + (href || "").slice(0, 60));
    await page.click("[aria-label='Zapisz tę ofertę']"); await page.waitForTimeout(400);
    say((await page.locator(".o-pill.sav").count()) === 1 && /Zapisana/.test(await t(".o-acts") || ""), "saving marks the row and the button");
    await page.click(".o-bar .q-seg button:nth-child(3)"); await page.waitForTimeout(900);
    say((await rows()) === 1 && (await t(".w-rt .w-sr")) === "1 oferta" && (await t(".s-lead-in")) === "Na później czeka", "the saved tab: " + (await rows()) + " row, title " + (await t(".s-lead-in")) + " " + (await t(".w-rt .w-sr")));
    await page.click(".o-bar .q-seg button:nth-child(2)"); await page.waitForTimeout(900);
    say((await rows()) === 2 && (await t(".w-rt .w-sr")) === "2 nowe oferty" && (await t(".s-lead-in")) === "Od wczoraj", "the new tab: " + (await rows()) + " rows, title " + (await t(".s-lead-in")) + " " + (await t(".w-rt .w-sr")));
    await page.click(".o-bar .q-seg button:nth-child(1)"); await page.waitForTimeout(900);
    await page.click("[aria-label='Odrzuć tę ofertę']"); await page.waitForTimeout(1300);
    say((await t(".w-rt .w-sr")) === "81 ofert" && /Odrzucona: Senior Fullstack Nodejs/.test(await t(".o-cur .u") || ""), "rejecting: " + (await t(".w-rt .w-sr")) + " / " + (await t(".o-cur .u")));
    say(/Python \+ React/.test(await t(".o-title") || "") && (await rows()) === 8, "the next offer opens and the list stays full: " + (await t(".o-title")));
    await page.click("text=Cofnij"); await page.waitForTimeout(1000);
    say((await t(".w-rt .w-sr")) === "82 oferty" && /Nodejs Engineer/.test(await t(".o-title") || ""), "Cofnij brings it back: " + (await t(".w-rt .w-sr")));
    await page.click("[aria-label='Kolejność ofert'] button:nth-child(2)"); await page.waitForTimeout(900);
    say(/\d/.test(await t(".o-row .am") || "") && (await page.locator(".o-grp").count()) === 0, "by pay: first is " + (await t(".o-row .am")) + ", no score headings");
    await page.click("[aria-label='Kolejność ofert'] button:nth-child(1)"); await page.waitForTimeout(700);
    await page.click("text=/Pokaż kolejn/"); await page.waitForTimeout(900);
    say((await rows()) === 16, "more rows: " + (await rows()));
    await page.click("[aria-label='Następna oferta']"); await page.waitForTimeout(800);
    say(/Oferta 5 z 82/.test(await t(".o-cur .n") || ""), "next: " + (await t(".o-cur .n")));
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll");
  } },
  f_oferty_phone: { w: 390, h: 844, strip: true, max: 1, props: {}, wait: 2200, run: async (page, say) => {
    const vis = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return !!e && e.getClientRects().length > 0; }, sel);
    say((await vis(".o-list")) && !(await vis(".a-sheet")) && !(await vis(".a-foot")), "phone starts on the list, no sheet, no foot");
    say(!(await vis(".o-mark")), "no row is marked before one was opened");
    await page.evaluate(() => window.scrollTo(0, 700)); await page.waitForTimeout(150);
    await page.click("li:nth-of-type(6) .o-row"); await page.waitForTimeout(900);
    say((await vis(".a-sheet")) && !(await vis(".o-list")) && (await vis(".a-foot")), "a tap opens the offer in the list's place, with the foot");
    say((await page.evaluate(() => window.scrollY)) === 0, "the offer starts at the top");
    await page.click("[aria-label='Wróć do listy ofert']"); await page.waitForTimeout(600);
    say((await vis(".o-list")) && !(await vis(".a-sheet")), "back returns to the list");
    say(Math.abs((await page.evaluate(() => window.scrollY)) - 700) < 4, "at the place it was left: " + (await page.evaluate(() => window.scrollY)));
    say(await vis(".o-mark"), "and the row just read is marked");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll at 390");
  } },
  o_undo: { w: 1440, h: 900, props: {}, wait: 2200, clicks: ["li:nth-of-type(4) .o-row", "[aria-label='Zapisz tę ofertę']", "li:nth-of-type(6) .o-row", "[aria-label='Odrzuć tę ofertę']"], clip: { x: 0, y: 330, width: 1440, height: 570 } },
  o_bye: { w: 1440, h: 900, props: {}, wait: 2200, click2: "li:nth-of-type(5) .o-row", framesClick: "[aria-label='Odrzuć tę ofertę']", frames: [120, 260, 420, 700, 1400], clip: { x: 640, y: 330, width: 720, height: 570 } },
  o_empty: { w: 1440, h: 900, props: {}, wait: 2200, clicks: [".o-bar .q-seg button:nth-child(3)"], clip: { x: 0, y: 330, width: 1440, height: 570 } },
  o_swap: { w: 1440, h: 900, props: {}, wait: 2200, framesClick: "li:nth-of-type(7) .o-row", frames: [70, 150, 230, 330, 600], clip: { x: 100, y: 330, width: 1260, height: 520 } },
  o_enter: { w: 1440, h: 900, props: {}, wait: 0, frames: [650, 800, 950, 1150, 1500], clip: { x: 100, y: 330, width: 1260, height: 570 } },
  f_oferty_back: { w: 1440, h: 900, props: { wizyta: "powrót" }, wait: 2200, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.replace(/\s+/g, " ").trim() : null; }, sel);
    say((await t(".s-lead-in")) === "Od ostatniej wizyty" && (await t(".w-rt .w-sr")) === "13 nowych ofert", "a return opens on what is new: " + (await t(".s-lead-in")) + " " + (await t(".w-rt .w-sr")));
    say((await page.locator(".o-bar .q-seg button[aria-pressed=true]").first().textContent()).replace(/\s+/g, " ").trim() === "Nowe13", "the Nowe tab is on");
    say((await page.locator(".o-pill.new").count()) === (await page.locator(".o-row").count()) - (await page.locator(".o-pill.exp").count()), "its rows carry the new mark");
    say(/Ostatnia wizyta 3 dni temu/.test(await t(".a-lede") || ""), "the lede says when the last visit was");
    await page.click(".o-bar .q-seg button:nth-child(1)"); await page.waitForTimeout(1000);
    say((await t(".s-lead-in")) === "Dla Ciebie mamy" && (await t(".w-rt .w-sr")) === "82 oferty", "all offers: " + (await t(".s-lead-in")) + " " + (await t(".w-rt .w-sr")));
    say((await page.locator(".o-row.seen").count()) >= 5, "offers read last time are stepped back: " + (await page.locator(".o-row.seen").count()));
    say((await t(".o-bar .q-seg button:nth-child(3)")) === "Zapisane2", "two were saved last time");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll");
  } },
  o_back: { w: 1440, h: 900, vh: 1700, props: { wizyta: "powrót" }, wait: 2200, clip: { x: 0, y: 0, width: 1440, height: 1640 } },
  o_back_all: { w: 1440, h: 900, vh: 1700, props: { wizyta: "powrót" }, wait: 2200, clicks: [".o-bar .q-seg button:nth-child(1)"], clip: { x: 0, y: 0, width: 1440, height: 1640 } },
  po_back: { w: 390, h: 844, strip: true, props: { wizyta: "powrót" }, wait: 2200, max: 2 },
  o_top: { w: 1440, h: 900, props: {}, wait: 2200, clip: { x: 0, y: 0, width: 1440, height: 420 } },
  o_lead: { w: 1440, h: 900, props: {}, wait: 2200, framesClick: ".o-bar .q-seg button:nth-child(3)", frames: [80, 200, 380, 800], clip: { x: 220, y: 60, width: 1000, height: 220 } },
  o_hb: { w: 1440, h: 600, vh: 600, props: { wizyta: "powrót" }, wait: 2200 },
  o_hb2: { w: 1440, h: 1400, vh: 1400, props: { wizyta: "powrót" }, wait: 2200 },
  o_h2: { w: 1440, h: 1400, vh: 1400, props: {}, wait: 2200 },
  o_hpb: { w: 390, h: 600, vh: 600, props: { wizyta: "powrót" }, wait: 2200 },
  g_mail: { w: 1440, h: 900, props: {}, wait: 3000 },
  g_code: { w: 1440, h: 900, props: { stan: "kod" }, wait: 3000 },
  g_h: { w: 1440, h: 600, vh: 600, props: {}, wait: 2600 },
  g_hp: { w: 390, h: 600, vh: 600, props: {}, wait: 2600 },
  g_send: { w: 1440, h: 900, props: { stan: "wysyłanie" }, wait: 3000, clip: { x: 300, y: 380, width: 840, height: 440 } },
  g_check: { w: 1440, h: 900, props: { stan: "sprawdzanie" }, wait: 3000, clip: { x: 300, y: 380, width: 840, height: 440 } },
  g_wrong: { w: 1440, h: 900, props: { stan: "zły kod" }, wait: 3000, clip: { x: 300, y: 380, width: 840, height: 440 } },
  g_in: { w: 1440, h: 900, props: { stan: "w środku" }, wait: 3000, clip: { x: 300, y: 380, width: 840, height: 440 } },
  g_invite: { w: 1440, h: 900, props: { wejscie: "zaproszenie" }, wait: 3000 },
  g_broken: { w: 1440, h: 900, props: { wejscie: "zaproszenie nie działa" }, wait: 3000 },
  g_zcode: { w: 1440, h: 900, props: { stan: "kod" }, wait: 3000, scale: 3, clip: { x: 580, y: 405, width: 280, height: 395 } },
  g_zmail: { w: 1440, h: 900, props: {}, wait: 3000, scale: 3, clip: { x: 580, y: 405, width: 280, height: 395 } },
  pg_mail: { w: 390, h: 844, strip: true, props: {}, wait: 3000, max: 2 },
  pg_code: { w: 390, h: 844, strip: true, props: { stan: "kod" }, wait: 3000, max: 2 },
  pg_320: { w: 320, h: 640, strip: true, props: { stan: "kod" }, wait: 3000, max: 2 },
  g_hi: { w: 1440, h: 600, vh: 600, props: { wejscie: "zaproszenie" }, wait: 2600 },
  g_hpc: { w: 390, h: 600, vh: 600, props: { stan: "kod" }, wait: 2600 },
  f_wejscie: { w: 1440, h: 900, props: {}, wait: 2600, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.replace(/\s+/g, " ").trim() : null; }, sel);
    say((await t("#g-t1")) === "Zaloguj się" && (await page.locator("#g-email").count()) === 1, "it opens on the e-mail step");
    await page.fill("#g-email", "to nie adres"); await page.click(".g-btn"); await page.waitForTimeout(300);
    say(/To nie wygląda na adres/.test(await t(".g-err") || "") && (await page.locator(".w-sw.error").count()) === 1, "a bad address is said so, and nothing is sent");
    await page.fill("#g-email", "rafal@example.com"); await page.waitForTimeout(100);
    say(!(await t(".g-err")), "typing again clears the error");
    await page.press("#g-email", "Enter"); await page.waitForTimeout(350);
    say(/Wysyłam kod/.test(await t(".g-btn") || "") && (await page.locator(".w-star").count()) === 1, "Enter sends: the button says so and the light goes round the sheet");
    await page.waitForTimeout(1100);
    say((await t("#g-t2")) === "Sprawdź skrzynkę" && /rafal@example\.com/.test(await t(".w-sw") || ""), "the code step comes, naming the address");
    say(await page.evaluate(() => document.activeElement && document.activeElement.id === "g-code"), "the code field has the focus");
    say(/ważny 9:5\d|ważny 10:00/.test(await t(".g-lab[for=g-code]") || "") && /Nowy kod za 0:5\d|Nowy kod za 1:00/.test(await t(".w-sw") || ""), "its clocks run: " + (await t(".g-lab[for=g-code]")) + " / " + (await t(".g-lnk")));
    await page.type("#g-code", "38a1"); await page.waitForTimeout(250);
    say((await page.inputValue("#g-code")) === "381" && (await page.locator(".g-slots i.f").count()) === 3, "only digits are taken: " + (await page.inputValue("#g-code")));
    const cur = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector(".g-cur")).transform).m41);
    say(Math.abs(cur - 121) < 2, "the place marker moved to the fourth place: " + Math.round(cur));
    await page.fill("#g-code", ""); await page.type("#g-code", "000000"); await page.waitForTimeout(300);
    say(/Sprawdzam/.test(await t(".g-btn") || ""), "six digits are checked without a click");
    await page.waitForTimeout(1300);
    say(/Kod się nie zgadza/.test(await t("#g-e2") || "") && (await page.inputValue("#g-code")) === "" && (await page.locator(".w-sw.error").count()) === 1, "a wrong code: said so, field emptied, the sheet turns orange");
    await page.click("text=Zmień adres"); await page.waitForTimeout(600);
    say((await t("#g-t1")) === "Zaloguj się" && (await page.inputValue("#g-email")) === "rafal@example.com", "Zmień adres goes back and keeps the address");
    await page.click(".g-btn"); await page.waitForTimeout(1500);
    await page.type("#g-code", "381204"); await page.waitForTimeout(1700);
    say(/Jesteś w środku/.test(await t(".w-paper") || "") && (await page.locator('a[href="OfertyPowrot.dc.html"]').count()) === 1, "a right code lets you in: the sheet turns to paper and leads to the offers");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll");
  } },
  f_wejscie_inv: { w: 1440, h: 900, props: { wejscie: "zaproszenie" }, wait: 2600, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.replace(/\s+/g, " ").trim() : null; }, sel);
    say((await t("#g-t1")) === "Załóż konto" && /ZAPROSZENIE/.test(await t(".w-sw") || "") && /Co jest w środku/.test(await t(".w-stage") || ""), "an invitation opens on making the account");
    await page.fill("#g-email", "rafal@example.com"); await page.click(".g-btn"); await page.waitForTimeout(1500);
    await page.type("#g-code", "381204"); await page.waitForTimeout(1700);
    say(/Konto gotowe/.test(await t(".w-paper") || "") && (await page.locator('a[href="Main.dc.html"]').count()) === 1, "and ends on the CV step");
  } },
  g_zinv: { w: 1440, h: 900, props: { wejscie: "zaproszenie" }, wait: 3000, scale: 2, clip: { x: 300, y: 400, width: 840, height: 410 } },
  c_dbg: { w: 1440, h: 900, props: {}, wait: 2500, run: async (page, say) => {
    const info = await page.evaluate(() => [...document.querySelectorAll(".a-fill")].slice(0, 3).map((e) => { const c = getComputedStyle(e); return [e.style.width, c.width, c.transform, c.animationName, c.animationDelay, c.animationPlayState, e.getAnimations().map((a) => a.playState + ":" + a.currentTime).join("|")].join(" ; "); }));
    say(true, "fills: " + JSON.stringify(info));
  } },
  t_tall: { w: 1440, h: 900, vh: 2400, props: {}, wait: 2500, clip: { x: 0, y: 0, width: 1440, height: 2400 } },
  t_fold: { w: 1440, h: 900, props: {}, wait: 2500 },
  t_zoom: { w: 1440, h: 900, vh: 1500, props: {}, wait: 2500, scale: 2, clip: { x: 640, y: 270, width: 720, height: 760 } },
  t_zoomfoot: { w: 1440, h: 900, props: {}, wait: 2500, scale: 2, clip: { x: 80, y: 800, width: 1280, height: 100 } },
  t_phone: { w: 390, h: 844, strip: true, props: {}, wait: 2500, max: 8 },
  t_320: { w: 320, h: 640, strip: true, props: {}, wait: 2500, max: 8 },
  t_tablet: { w: 768, h: 1024, strip: true, props: {}, wait: 2500, max: 4, sheetScale: 1 },
  t_h: { w: 1440, h: 600, vh: 600, props: {}, wait: 2500 },
  t_hp: { w: 390, h: 600, vh: 600, props: {}, wait: 2500 },
  t_cvflow: { w: 1440, h: 900, props: {}, wait: 2000, framesClick: ".c-str .r", frames: [200, 900, 1700, 2600, 4400, 6400, 7400, 8400] },
  t_wymflow: { w: 1440, h: 900, props: { wiersz: "Stawka" }, wait: 2000, framesClick: ".q-pane .q-chip:nth-of-type(2)", frames: [80, 220, 420, 900], clip: { x: 0, y: 60, width: 1440, height: 840 } },
  f_tab_wym: { w: 1440, h: 900, props: {}, wait: 1800, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.replace(/\s+/g, " ").trim() : null; }, sel);
    const seen = (sel) => page.evaluate((x) => { const e = document.querySelector(x); if (!e) return false; const c = getComputedStyle(e); return c.visibility !== "hidden" && c.display !== "none" && +c.opacity > 0.9; }, sel);
    say((await page.locator(".a-steps").count()) === 0 && (await t(".o-nv [aria-current=page]")) === "Wymagania" && (await page.locator(".o-nv a").count()) === 4, "no onboarding steps; the header has the app's navigation, Wymagania current");
    say((await t(".s-lead-in")) === "Te wymagania dają" && (await t(".w-rt .w-sr")) === "82 oferty", "the title says what the saved search gives: " + (await t(".s-lead-in")) + " " + (await t(".w-rt .w-sr")));
    say((await page.locator(".q-row.todo, .q-row.done").count()) === 0 && (await page.locator(".q-row").count()) === 8, "eight lines, none waiting and none ticked");
    say(!(await seen(".q-str .b")) && (await seen(".q-str .a")), "nothing to save: no paper button, a quiet way back to the offers");
    await page.click("ol li:nth-child(5) .q-row"); await page.waitForTimeout(600);
    say(/05\s*Stawka/.test(await t(".q-pane h2") || ""), "any line opens its editor: " + (await t(".q-pane h2")));
    await page.click(".q-pane .q-chip:nth-of-type(2)"); await page.waitForTimeout(1100);
    say((await t(".s-lead-in")) === "Do zapisania" && (await t(".w-rt .w-sr")) === "1 zmiana", "one change: " + (await t(".s-lead-in")) + " " + (await t(".w-rt .w-sr")));
    say((await page.locator(".q-row.chg").count()) === 1 && /było: bez limitu/.test(await t("ol li:nth-child(5) .q-row") || ""), "the changed line keeps what it said before: " + (await t("ol li:nth-child(5) .q-row")));
    say((await seen(".q-str .b")) && (await page.locator('.q-str a.b[href="SzukaniePonowne.dc.html"]').count()) === 1 && /Stawka/.test(await t(".q-stl .b") || ""), "the foot names it and offers to save and search again");
    await page.click("ol li:nth-child(4) .q-row"); await page.waitForTimeout(600);
    await page.click(".q-pane .q-opt:nth-child(2)"); await page.click(".q-pane .q-opt:nth-child(3)"); await page.waitForTimeout(1100);
    say((await t(".w-rt .w-sr")) === "2 zmiany" && /Gdzie, Stawka/.test(await t(".q-stl .b") || ""), "two changes, named in the sheet's order: " + (await t(".w-rt .w-sr")) + " / " + (await t(".q-stl .b")));
    say(/było: zdalnie lub Kraków/.test(await t("ol li:nth-child(4) .q-row") || ""), "the place line: " + (await t("ol li:nth-child(4) .q-row")));
    await page.click(".q-stl .b button"); await page.waitForTimeout(1100);
    say((await t(".w-rt .w-sr")) === "82 oferty" && (await page.locator(".q-row.chg").count()) === 0 && !(await seen(".q-str .b")), "Cofnij zmiany brings the saved search back");
    await page.click("ol li:nth-child(5) .q-row"); await page.waitForTimeout(400);
    await page.click(".q-pane .q-chip:nth-of-type(2)"); await page.waitForTimeout(600);
    await page.click(".q-pane .q-chip:nth-of-type(2)"); await page.waitForTimeout(1100);
    say((await t(".w-rt .w-sr")) === "82 oferty" && (await page.locator(".q-row.chg").count()) === 0, "a change set back by hand is no change");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll");
  } },
  f_tab_wym_phone: { w: 390, h: 844, strip: true, max: 1, props: {}, wait: 1800, run: async (page, say) => {
    const shown = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0; }, sel);
    const cls = () => page.evaluate(() => document.querySelector("#root > div").className);
    say(!(await shown(".q-col")) && (await shown(".a-sheet")) && (await page.locator(".q-row").count()) === 8, "the list of eight lines is the screen");
    say(!(await shown(".q-afoot")), "nothing changed, nothing open: no foot");
    await page.evaluate(() => window.scrollTo(0, 500)); await page.waitForTimeout(200);
    const y0 = await page.evaluate(() => Math.round(window.scrollY));
    await page.click("ol li:nth-child(5) .q-row"); await page.waitForTimeout(900);
    say(/is-open/.test(await cls()) && (await shown(".q-col")) && !(await shown(".a-sheet")) && !(await shown(".a-hero")), "a tapped line opens its editor in the list's place");
    const top = await page.evaluate(() => Math.round(document.querySelector(".q-col").getBoundingClientRect().top));
    say(top >= 0 && top < 300, "the editor's head is in view: " + top);
    say((await shown(".q-afoot")) && (await shown(".q-bk")), "the foot comes with the way back");
    await page.click(".q-pane .q-chip:nth-of-type(2)"); await page.waitForTimeout(900);
    say((await shown(".q-str .b")), "a change brings the save button");
    await page.click(".q-bk"); await page.waitForTimeout(700);
    const y = await page.evaluate(() => Math.round(window.scrollY));
    say(!/is-open/.test(await cls()) && y0 > 100 && Math.abs(y - y0) < 30, "back on the list, where it was scrolled to: " + y + " (was " + y0 + ")");
    say((await page.locator(".q-row.chg").count()) === 1 && (await shown(".q-un")) && (await shown(".q-str .b")), "the list marks the change; the foot offers undo and save");
    await page.click(".q-un"); await page.waitForTimeout(900);
    say((await page.locator(".q-row.chg").count()) === 0 && !(await shown(".q-afoot")), "undo: the saved search is back and the foot leaves");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll at 390");
  } },
  f_tab_cv: { w: 1440, h: 900, props: {}, wait: 1800, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.replace(/\s+/g, " ").trim() : null; }, sel);
    const cls = () => page.evaluate(() => document.querySelector("#root > div").className);
    const seen = (sel) => page.evaluate((x) => { const e = document.querySelector(x); if (!e) return false; const c = getComputedStyle(e); return c.visibility !== "hidden" && c.display !== "none" && +c.opacity > 0.9; }, sel);
    say((await page.locator(".a-steps").count()) === 0 && (await t(".o-nv [aria-current=page]")) === "CV", "no onboarding steps; the navigation has CV current");
    say(/ph-rest/.test(await cls()) && (await t(".s-lead-in")) === "Z CV wychodzi" && (await t(".w-rt .w-sr")) === "Senior Fullstack Developer", "it opens on what is known, without reading again: " + (await t(".s-lead-in")) + " " + (await t(".w-rt .w-sr")));
    say((await page.locator(".a-row .a-tg").count()) === 0 && (await page.locator(".a-open span", { hasText: /^szukasz$/ }).count()) === 2, "no ticks on the list; the two searched technologies are marked");
    say((await page.locator(".a-fold2.shut .c-diff").count()) === 4, "nothing to compare yet: the differences are folded away");
    await page.evaluate(() => window.scrollTo(0, 700)); await page.waitForTimeout(200);
    await page.click(".c-str .r"); await page.waitForTimeout(500);
    say(/ph-busy/.test(await cls()) && /Wgrywam nowe CV/.test(await t("section[aria-label='Odczyt CV'] h2") || "") && (await page.locator(".a-cv.up").count()) === 1 && (await page.locator(".c-res.dim").count()) === 1, "a new CV: its upload is shown, the old page and results step back");
    say(/Wgrywam… \d+%/.test(await t(".c-busy") || ""), "the button says so: " + (await t(".c-busy")));
    await page.waitForTimeout(1900);
    say(/Czytam nowe CV/.test(await t("section[aria-label='Odczyt CV'] h2") || "") && /_v2\.pdf/.test(await t(".a-sin") || "") && (await page.evaluate(() => window.scrollY)) < 5, "then it is read, from the top of the page: " + (await t("section[aria-label='Odczyt CV'] h2")));
    await page.waitForTimeout(5400);
    say(/ph-new/.test(await cls()) && (await t(".s-lead-in")) === "Z nowego CV wychodzi" && (await t(".w-rt .w-sr")) === "Senior Fullstack Developer", "read: " + (await t(".s-lead-in")) + " " + (await t(".w-rt .w-sr")));
    say((await page.locator(".a-fold2:not(.shut) .c-diff").count()) === 4 && (await page.locator(".mk.t.n").count()) >= 4, "what changed is listed and marked in the CV: " + (await page.locator(".mk.t.n").count()) + " marks");
    say((await seen(".c-str a.n")) && (await page.locator('.c-str a.n[href="SzukaniePonowne.dc.html"]').count()) === 1 && (await page.locator(".c-res.dim").count()) === 0, "the foot offers to save it and score the offers again");
    say(/22 znalezione · 18 z latami · 3 bez dat/.test(await t("#a-h-tech + span") || ""), "the list is the new CV's: " + (await t("#a-h-tech + span")));
    await page.click(".c-stl .n button"); await page.waitForTimeout(1200);
    say(/ph-rest/.test(await cls()) && (await t(".s-lead-in")) === "Z CV wychodzi" && /CV_Rafal_2026\.pdf/.test(await t(".a-sin") || "") && (await page.locator(".mk.t.n").count()) === 0, "Zostań przy poprzednim puts the old CV back");
    await page.click(".a-swb"); await page.waitForTimeout(500);
    say(/Zapisane\. Oceny ofert/.test(await t(".c-res") || ""), "confirming Vue.js is saved at once");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll");
  } },
  f_aplikacje: { w: 1440, h: 900, props: {}, wait: 1800, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.replace(/\s+/g, " ").trim() : null; }, sel);
    const heads = () => page.evaluate(() => [...document.querySelectorAll(".o-grp")].map((e) => e.textContent.replace(/\s+/g, " ").trim()));
    say((await page.locator(".o-nv a").count()) === 4 && (await t(".o-nv [aria-current=page]")) === "Aplikacje", "the navigation has four places, Aplikacje current");
    say((await t(".s-lead-in")) === "W toku masz" && (await t(".w-rt .w-sr")) === "6 aplikacji" && (await page.locator(".o-row").count()) === 6, "six running applications: " + (await t(".s-lead-in")) + " " + (await t(".w-rt .w-sr")));
    say(JSON.stringify(await heads()) === JSON.stringify(["Oferta na stole1", "Rozmowy2", "Czekasz na odpowiedź2", "Cisza od ponad 14 dni1"]), "grouped by what they need: " + JSON.stringify(await heads()));
    say(/Scalo/.test(await t(".o-doc") || "") && (await page.locator(".p-step").count()) === 3 && /Oferta/.test(await t(".p-step.on") || "") && (await t(".o-go")) === "Przyjmuję ofertę", "the first one is open: an offer on the table, and the way on says " + (await t(".o-go")));
    await page.locator(".o-row").nth(1).click(); await page.waitForTimeout(700);
    say(/JetBridge/.test(await t(".o-doc") || "") && (await page.inputValue("#p-term")) === "wt. 1 gru, 11:00" && (await t(".o-go")) === "Jest oferta", "a talk has its date and the next stage: " + (await t(".o-go")));
    await page.fill("#p-term", "śr. 2 gru, 10:00"); await page.waitForTimeout(300);
    say(/śr\. 2 gru/.test(await t(".o-row.now .pr") || ""), "a changed date shows on the list: " + (await t(".o-row.now .pr")));
    await page.locator(".o-row").nth(3).click(); await page.waitForTimeout(700);
    say(/Verita HR/.test(await t(".o-doc") || "") && (await t(".o-go")) === "Mam rozmowę" && /Czekasz na odpowiedź/.test(await t(".o-doc") || ""), "one that waits: " + (await t(".o-go")));
    await page.click(".o-go"); await page.waitForTimeout(900);
    say((await heads())[1] === "Rozmowy3" && /dziś\s*Zaproszenie na rozmowę/.test(await t(".p-ev") || "") && /Rozmowa/.test(await t(".p-step.on") || ""), "Mam rozmowę moves it to the talks and writes it down: " + (await t(".p-ev")));
    say(await page.evaluate(() => /has-undo/.test(document.querySelector("#root > div").className)), "the change can be taken back");
    await page.click(".o-cur .u button"); await page.waitForTimeout(800);
    say((await heads())[1] === "Rozmowy2" && (await t(".o-go")) === "Mam rozmowę", "Cofnij puts it back");
    await page.click("text=Przyszła odmowa"); await page.waitForTimeout(1200);
    say((await t(".w-rt .w-sr")) === "5 aplikacji" && (await t(".o-go")) === "Otwórz ponownie" && /Zamknięte3/.test(await t(".o-bar") || ""), "a refusal closes it: " + (await t(".w-rt .w-sr")) + ", " + (await t(".o-bar")));
    await page.waitForTimeout(6400);
    await page.click(".o-bar .q-seg button:nth-child(2)"); await page.waitForTimeout(1100);
    say((await t(".s-lead-in")) === "Za Tobą" && (await t(".w-rt .w-sr")) === "3 aplikacje" && (await page.locator(".o-row").count()) === 3 && (await page.locator(".o-grp").count()) === 0, "the closed ones: " + (await t(".s-lead-in")) + " " + (await t(".w-rt .w-sr")));
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll");
  } },
  f_aplikacje_phone: { w: 390, h: 844, strip: true, max: 1, props: {}, wait: 1800, run: async (page, say) => {
    const shown = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0; }, sel);
    say(!(await shown(".a-sheet")) && (await page.locator(".o-row").count()) === 6 && !(await shown(".a-foot")), "the list is the screen, no sheet and no foot");
    await page.locator(".o-row").nth(1).click(); await page.waitForTimeout(900);
    say((await shown(".a-sheet")) && !(await shown(".o-list")) && (await shown(".a-foot")) && (await shown(".o-back")), "a tapped row opens its sheet, with the way back and the way on");
    await page.click(".o-back"); await page.waitForTimeout(600);
    say(!(await shown(".a-sheet")) && (await shown(".o-list")), "back to the list");
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll at 390");
  } },
  f_oferty_ask: { w: 1440, h: 900, props: {}, wait: 2200, run: async (page, say) => {
    const t = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return e ? e.textContent.replace(/\s+/g, " ").trim() : null; }, sel);
    const cls = () => page.evaluate(() => document.querySelector("#root > div").className);
    say((await page.locator(".o-nv a").count()) === 4 && !/has-ask/.test(await cls()), "four places in the navigation; nothing is asked at the start");
    await page.$eval(".a-foot a.o-go", (el) => el.addEventListener("click", (e) => e.preventDefault(), true));
    await page.click(".a-foot a.o-go"); await page.waitForTimeout(300);
    say(!/has-ask/.test(await cls()), "the question does not flash up at once");
    await page.waitForTimeout(1100);
    say(/has-ask/.test(await cls()) && /Braver IT.*CV wysłane\?/.test(await t(".o-ask") || "") && (await page.evaluate(() => { const m = document.querySelector(".o-modal"), c = getComputedStyle(m); return c.visibility === "visible" && +c.opacity > 0.9 && m.getBoundingClientRect().height >= window.innerHeight; })), "after the advert a dialog over the whole page asks: " + (await t(".o-ask")));
    say(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains("o-yes")), "its first answer has the focus");
    await page.keyboard.press("Escape"); await page.waitForTimeout(500);
    say(!/has-ask/.test(await cls()), "Escape closes it without writing anything down");
    await page.click(".a-foot a.o-go"); await page.waitForTimeout(1300);
    await page.click(".o-no"); await page.waitForTimeout(500);
    say(!/has-ask/.test(await cls()) && (await page.locator(".o-pill.snt").count()) === 0, "Jeszcze nie: nothing is written down");
    await page.click(".a-foot a.o-go"); await page.waitForTimeout(1300);
    await page.click(".o-yes"); await page.waitForTimeout(600);
    say((await page.locator(".o-row.now .o-pill.snt").count()) === 1 && /ma już kartkę w Aplikacjach/.test(await t(".o-cur .k") || "") && (await page.locator('.o-cur a[href="Aplikacje.dc.html"]').count()) === 1, "Tak: the row is marked and the foot leads to its sheet");
    await page.waitForTimeout(5600);
    say(!/has-ask/.test(await cls()) && /CV wysłane dziś/.test(await t(".o-cur .n") || "") && /^Ogłoszenie/.test(await t(".a-foot a.o-go") || ""), "then the foot is the offer's again: " + (await t(".o-cur .n")) + " / " + (await t(".a-foot a.o-go")));
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    say(!over, "no sideways scroll");
  } },
  t_gaps: { w: 1440, h: 900, vh: 2400, props: {}, wait: 2500, clip: { x: 700, y: 1180, width: 720, height: 620 } },
  audit_d: { w: 1440, h: 900, props: {}, wait: 2600, run: async (page, say) => {
    const m = await page.evaluate(() => {
      const q = (s) => document.querySelector(s), b = (e) => (e ? e.getBoundingClientRect() : null), R = Math.round;
      const hero = q(".a-hero"), h1 = q(".a-h1"), lede = hero ? hero.querySelector("p") : null, work = q(".a-work"), sheet = [...document.querySelectorAll(".a-sheet")].find((e) => e.offsetParent), foot = [...document.querySelectorAll(".a-foot")].find((e) => e.offsetParent), footer = q("footer"), wrap = q("main .w-wrap"), head = q("header"), steps = q(".a-steps"), nav = q(".o-nv");
      const out = {};
      out.header = head ? R(b(head).height) : null;
      out.aboveH1 = h1 ? R(b(h1).top - (steps ? b(steps).bottom : b(head).bottom)) : null;
      out.h1 = h1 ? getComputedStyle(h1).fontSize + "/" + R(b(h1).height) : null;
      out.ledeGap = lede && h1 ? R(b(lede).top - b(h1).bottom) : null;
      out.lede = lede ? getComputedStyle(lede).fontSize + "/" + R(b(lede).height) + " w" + R(b(lede).width) : null;
      out.workGap = work && lede ? R(b(work).top - b(lede).bottom) : null;
      out.side = wrap ? getComputedStyle(wrap).paddingLeft : null;
      if (sheet) { const inner = sheet.querySelector(".a-sin") || sheet, cs = getComputedStyle(inner); out.sheet = R(b(sheet).width) + " pad " + cs.paddingTop + " " + cs.paddingRight + " " + cs.paddingBottom; }
      const col = work ? [...work.children].find((e) => !e.classList.contains("a-sheet") && e.offsetParent) : null;
      out.colGap = work ? getComputedStyle(work).columnGap + "/" + getComputedStyle(work).rowGap : null;
      if (foot) { const fw = foot.querySelector(".w-wrap"), cs = getComputedStyle(fw); out.foot = "gap " + R(b(foot).top - (work ? b(work).bottom : 0)) + " h" + R(b(foot).height) + " pad " + cs.paddingTop + "/" + cs.paddingBottom; const btn = [...foot.querySelectorAll("a,button")].filter((e) => e.offsetParent).map((e) => R(b(e).height)); out.footBtns = [...new Set(btn)].join(","); }
      out.footer = footer ? R(b(footer).height) : null;
      out.page = document.documentElement.scrollHeight;
      return out;
    });
    say(true, "AUDIT " + JSON.stringify(m));
  } },
  audit_p: { w: 390, h: 844, strip: true, max: 1, props: {}, wait: 2600, run: async (page, say) => {
    const m = await page.evaluate(() => {
      const q = (s) => document.querySelector(s), b = (e) => (e ? e.getBoundingClientRect() : null), R = Math.round;
      const hero = q(".a-hero"), h1 = q(".a-h1"), lede = hero ? hero.querySelector("p") : null, work = q(".a-work"), sheet = [...document.querySelectorAll(".a-sheet")].find((e) => e.offsetParent), foot = [...document.querySelectorAll(".a-foot")].find((e) => e.offsetParent), footer = q("footer"), wrap = q("main .w-wrap"), head = q("header"), steps = q(".a-steps"), nav = q(".o-nv");
      const out = {};
      out.header = head ? R(b(head).height) : null;
      out.aboveH1 = h1 ? R(b(h1).top - (steps ? b(steps).bottom : b(head).bottom)) : null;
      out.h1 = h1 ? getComputedStyle(h1).fontSize + "/" + R(b(h1).height) : null;
      out.ledeGap = lede && h1 ? R(b(lede).top - b(h1).bottom) : null;
      out.lede = lede ? getComputedStyle(lede).fontSize + "/" + R(b(lede).height) + " w" + R(b(lede).width) : null;
      out.workGap = work && lede ? R(b(work).top - b(lede).bottom) : null;
      out.side = wrap ? getComputedStyle(wrap).paddingLeft : null;
      if (sheet) { const inner = sheet.querySelector(".a-sin") || sheet, cs = getComputedStyle(inner); out.sheet = R(b(sheet).width) + " pad " + cs.paddingTop + " " + cs.paddingRight + " " + cs.paddingBottom; }
      const col = work ? [...work.children].find((e) => !e.classList.contains("a-sheet") && e.offsetParent) : null;
      out.colGap = work ? getComputedStyle(work).columnGap + "/" + getComputedStyle(work).rowGap : null;
      if (foot) { const fw = foot.querySelector(".w-wrap"), cs = getComputedStyle(fw); out.foot = "gap " + R(b(foot).top - (work ? b(work).bottom : 0)) + " h" + R(b(foot).height) + " pad " + cs.paddingTop + "/" + cs.paddingBottom; const btn = [...foot.querySelectorAll("a,button")].filter((e) => e.offsetParent).map((e) => R(b(e).height)); out.footBtns = [...new Set(btn)].join(","); }
      out.footer = footer ? R(b(footer).height) : null;
      out.page = document.documentElement.scrollHeight;
      return out;
    });
    say(true, "AUDIT " + JSON.stringify(m));
  } },
  t_apflow: { w: 1440, h: 900, props: {}, wait: 2200, clicks: [".o-row >> nth=3"], framesClick: ".a-foot .o-go", frames: [90, 220, 420, 900], clip: { x: 100, y: 250, width: 1240, height: 650 } },
  q_spec_l: { w: 3280, h: 1400, vh: 1400, props: {}, wait: 1800, clip: { x: 0, y: 0, width: 1700, height: 1400 } },
  q_spec_r: { w: 3280, h: 1400, vh: 1400, props: {}, wait: 1800, clip: { x: 1580, y: 0, width: 1700, height: 1400 } },
  q_tab: { w: 1000, h: 900, vh: 1500, props: {}, wait: 1800, full: true },
  q_phone320: { w: 320, h: 700, props: {}, wait: 1800, full: true },
  a_read: { w: 1440, h: 900, props: {}, wait: 2900 },
  a_hover: { w: 1440, h: 900, vh: 1300, props: { stan: "wynik" }, wait: 1800, hover: ".a-item:nth-child(3) .a-open", clip: { x: 100, y: 340, width: 1240, height: 900 } },
  a_hoverfact: { w: 1440, h: 900, vh: 1300, props: { stan: "wynik" }, wait: 1800, hover: ".a-fact:nth-child(3)", clip: { x: 100, y: 340, width: 1240, height: 560 } },
  a_all: { w: 1440, h: 900, vh: 2400, props: { stan: "wynik" }, wait: 1800, scale: 1, click2: ".a-more", clip: { x: 640, y: 1150, width: 720, height: 760 } },
  a_fold: { w: 1440, h: 900, props: { stan: "wynik" }, wait: 1800 },
  a_done: { w: 1440, h: 900, vh: 1900, props: {}, wait: 7400, full: true },
  a_wynik: { w: 1440, h: 900, vh: 1900, props: { stan: "wynik" }, wait: 1800, full: true },
  a_frozen: { w: 1440, h: 900, vh: 1200, props: { stan: "czytanie" }, wait: 1800, full: true },
  a_zsheet: { w: 1440, h: 900, vh: 1900, props: { stan: "wynik" }, wait: 1800, scale: 2, clip: { x: 100, y: 300, width: 560, height: 760 } },
  a_zres: { w: 1440, h: 900, vh: 1900, props: { stan: "wynik" }, wait: 1800, scale: 2, clip: { x: 640, y: 300, width: 720, height: 800 } },
  a_zres2: { w: 1440, h: 900, vh: 1900, props: { stan: "wynik" }, wait: 1800, scale: 2, click2: ".a-open", clip: { x: 640, y: 700, width: 720, height: 860 } },
  a_land: { w: 1440, h: 900, props: {}, wait: 0, frames: [5350, 5650, 5800, 6000, 6500], clip: { x: 120, y: 60, width: 1200, height: 420 } },
  a_phone: { w: 390, h: 844, props: { stan: "wynik" }, wait: 1800, full: true },
  a_tablet: { w: 820, h: 1100, vh: 2600, props: { stan: "wynik" }, wait: 1800, full: true },
  bg: { w: 1440, h: 900, props: {}, wait: 3200, mouse: [430, 470] },
  bgdots: { w: 1440, h: 900, props: { tlo: "same kropki" }, wait: 3200, mouse: [1010, 330] },
  bgzoom: { w: 1440, h: 900, props: {}, wait: 3200, scale: 2, mouse: [430, 470], clip: { x: 180, y: 60, width: 760, height: 560 } },
  bgphone: { w: 390, h: 844, props: {}, wait: 3200 },
  zfocus: { w: 1440, h: 900, props: {}, wait: 1500, scale: 2, tabs: 3, clip: { x: 270, y: 390, width: 900, height: 480 } },
  zfocusdone: { w: 1440, h: 900, props: { stan: "gotowe" }, wait: 1800, scale: 2, tabs: 3, hover: ".w-b2", clip: { x: 270, y: 390, width: 900, height: 480 } },
  phone320: { w: 320, h: 700, props: {}, wait: 2300, full: true },
  zhead: { w: 1440, h: 900, props: {}, wait: 1500, scale: 2, clip: { x: 0, y: 0, width: 1440, height: 66 } },
  zhero: { w: 1440, h: 900, props: {}, wait: 1500, scale: 2, clip: { x: 320, y: 90, width: 800, height: 300 } },
  zsheet: { w: 1440, h: 900, props: {}, wait: 1500, scale: 2, clip: { x: 270, y: 390, width: 900, height: 480 } },
  zsteps: { w: 1440, h: 900, props: {}, wait: 3200, scale: 2, clip: { x: 100, y: 860, width: 1240, height: 280 }, tall: true },
  zstepsdone: { w: 1440, h: 900, props: { stan: "gotowe" }, wait: 3200, scale: 2, clip: { x: 100, y: 860, width: 1240, height: 280 }, tall: true },
  stepsanim: { w: 1440, h: 900, props: {}, wait: 0, tall: true, frames: [1150, 1350, 1600, 2000], clip: { x: 100, y: 860, width: 1240, height: 280 } },
  zdone: { w: 1440, h: 900, props: { stan: "gotowe" }, wait: 1800, scale: 2, clip: { x: 270, y: 390, width: 900, height: 480 } },
  zbusy: { w: 1440, h: 900, props: { stan: "wgrywanie" }, wait: 1500, scale: 2, clip: { x: 270, y: 390, width: 900, height: 480 } },
  zerror: { w: 1440, h: 900, props: { stan: "błąd" }, wait: 1500, scale: 2, clip: { x: 270, y: 390, width: 900, height: 480 } },
  zover: { w: 1440, h: 900, props: { stan: "przeciąganie" }, wait: 1500, scale: 2, clip: { x: 270, y: 390, width: 900, height: 480 } },
  zhover: { w: 1440, h: 900, props: {}, wait: 1500, scale: 2, hover: ".w-drop", clip: { x: 270, y: 390, width: 900, height: 480 } },
};

(async () => {
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  for (const name of wanted) {
    const sc = SCENARIOS[name];
    if (!sc) { console.log("unknown scenario", name); continue; }
    const page = await browser.newPage({ viewport: { width: sc.w, height: sc.h }, deviceScaleFactor: sc.scale || (sc.w <= 800 ? 2 : 1) });
    if (sc.tall) await page.setViewportSize({ width: sc.w, height: 1300 });
    if (sc.w <= 800 && !sc.strip) await page.setViewportSize({ width: sc.w, height: 4200 });
    if (sc.vh) await page.setViewportSize({ width: sc.w, height: sc.vh });
    const logs = [];
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") logs.push(m.type() + ": " + m.text()); });
    page.on("pageerror", (e) => logs.push("pageerror: " + e.message));
    await page.setContent(pageHtml(sc.props), { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(sc.wait);
    for (let i = 0; i < (sc.tabs || 0); i++) await page.keyboard.press("Tab");
    if (sc.mouse) { await page.mouse.move(sc.mouse[0] - 40, sc.mouse[1] - 30); await page.mouse.move(sc.mouse[0], sc.mouse[1], { steps: 6 }); await page.waitForTimeout(700); }
    if (sc.hover) await page.hover(sc.hover);
    if (sc.hover) await page.waitForTimeout(400);
    if (sc.click2) { await page.click(sc.click2); await page.waitForTimeout(700); }
    for (const sel of sc.clicks || []) { await page.click(sel); await page.waitForTimeout(250); }
    if (sc.run) {
      const notes = [];
      try { await sc.run(page, (ok, what) => notes.push((ok ? "  ok    " : "  FAIL  ") + what)); } catch (e) { notes.push("  FAIL  threw: " + e.message.split("\n")[0]); }
      console.log(name, "checks:\n" + notes.join("\n"));
    }
    if (sc.clicks) await page.waitForTimeout(600);
    if (sc.focus) { await page.focus(sc.focus); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); await page.waitForTimeout(300); }
    if (sc.click) {
      await page.click(sc.click);
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(outDir, name + "-1busy.png"), clip: { x: 320, y: 380, width: 800, height: 470 } });
      await page.waitForTimeout(1150);
      await page.screenshot({ path: path.join(outDir, name + "-2reveal.png"), clip: { x: 320, y: 380, width: 800, height: 470 } });
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(outDir, name + "-3done.png"), clip: { x: 320, y: 380, width: 800, height: 470 } });
    } else if (sc.strip) {
      // A real viewport, scrolled screen by screen (sticky bars sit where they would on the device), laid out in one picture
      const total = await page.evaluate(() => document.documentElement.scrollHeight);
      const shots = [];
      for (let y = 0; ; y += sc.h) {
        const at = Math.min(y, Math.max(0, total - sc.h));
        await page.evaluate((yy) => window.scrollTo(0, yy), at);
        await page.waitForTimeout(sc.stripWait || 250);
        shots.push((await page.screenshot()).toString("base64"));
        if (at + sc.h >= total || shots.length >= (sc.max || 8)) break;
      }
      const per = sc.per || 4;
      for (let i = 0; i * per < shots.length; i++) {
        const part = shots.slice(i * per, i * per + per);
        const sheet = await browser.newPage({ viewport: { width: part.length * (sc.w + 12) + 12, height: sc.h + 24 }, deviceScaleFactor: sc.sheetScale || 2 });
        await sheet.setContent('<body style="margin:0;background:#3A3A3A;display:flex;gap:12px;padding:12px">' + part.map((b) => '<img src="data:image/png;base64,' + b + '" style="display:block;width:' + sc.w + 'px;height:' + sc.h + 'px">').join("") + "</body>");
        await sheet.screenshot({ path: path.join(outDir, name + (i ? "-" + i : "") + ".png") });
        await sheet.close();
      }
      console.log(name, "screens", shots.length, "total", total);
    } else if (sc.frames) {
      // Frames at set times after the page mounted
      if (sc.framesClick) await page.click(sc.framesClick, { noWaitAfter: true });
      const t0 = Date.now();
      for (let i = 0; i < sc.frames.length; i++) {
        await page.waitForTimeout(Math.max(0, sc.frames[i] - (Date.now() - t0)));
        await page.screenshot({ path: path.join(outDir, name + "-" + i + ".png"), clip: sc.clip });
      }
    } else if (sc.burst) {
      // Frames across one change of role
      await page.waitForFunction(() => document.querySelector(".w-rout") && document.querySelector(".w-rout").children.length > 0, null, { timeout: 4000 });
      for (let i = 0; i < 5; i++) {
        await page.screenshot({ path: path.join(outDir, name + "-" + i + ".png"), clip: { x: 320, y: 110, width: 800, height: 200 } });
        await page.waitForTimeout(40);
      }
    } else {
      await page.screenshot(sc.clip ? { path: path.join(outDir, name + ".png"), clip: sc.clip } : { path: path.join(outDir, name + ".png"), fullPage: !!sc.full });
    }
    if (sc.geo) {
      const geo = await page.evaluate(() => {
        const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2) }; };
        const h1 = document.querySelector(".w-h1");
        const bl = [...document.querySelectorAll(".w-l2 > .w-bl")];
        return {
          h1: r(h1), words: [...document.querySelectorAll(".w-bt")].map((w) => ({ t: w.textContent, r: r(w) })),
          l2: r(document.querySelector(".w-l2")), jako: r(bl[0]), pill: r(document.querySelector(".w-rt")), inner: r(document.querySelector(".w-rin")),
          role: document.querySelector(".w-rt .w-sr").textContent, page: { h: document.documentElement.scrollHeight },
          sheet: r(document.querySelector(".w-sw")), steps: r(document.querySelector(".w-steps")), footer: r(document.querySelector("footer")),
          errors: window.__errors, monoOk: document.fonts.check("12px 'IBM Plex Mono'"), fonts: [...document.fonts].map((f) => f.family + ' ' + f.weight + ' ' + f.status),
        };
      });
      fs.writeFileSync(path.join(outDir, "geo.json"), JSON.stringify(geo, null, 2));
    }
    console.log(name, "page height", await page.evaluate(() => document.documentElement.scrollHeight), "errors", JSON.stringify(await page.evaluate(() => window.__errors)));
    if (logs.length) console.log(name, "LOGS:\n  " + [...new Set(logs)].slice(0, 12).join("\n  "));
    await page.close();
    console.log("ok", name);
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
