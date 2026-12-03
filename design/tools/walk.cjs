// A walk through the whole app as one new person, against the real local backend:
// gate → CV → analysis → requirements → search → offers → application → tabs → a newer CV → the sample account → an invitation.
// usage: node walk.cjs <port of the app> <out dir> [port of the API, default 8010]
// Needs the API running with DEV_LOGIN_CODE=000000 and DEV_TOOLS=true (the repo's .env): the code signs in without a
// mailbox, the tools take the walk's made-up accounts (…@example.com) away before it starts. Nothing leaves the machine.
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
const PW = path.join(process.env.LOCALAPPDATA, "npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core");
const CH = path.join(process.env.LOCALAPPDATA, "ms-playwright/chromium-1248/chrome-win64/chrome.exe");
const { chromium } = require(path.join(PW, "index.js"));

const [port, out, apiPort = "8010"] = process.argv.slice(2);
const base = "http://localhost:" + port;
const api = "http://127.0.0.1:" + apiPort + "/api";
const BACKEND = path.join(__dirname, "../../backend");
const CODE = "000000";
let failed = 0;
const ok = (cond, what, got) => {
  if (!cond) failed++;
  console.log((cond ? "PASS  " : "FAIL  ") + what + (cond || got === undefined ? "" : "   → got: " + JSON.stringify(got)));
};
const flat = (s) => (s || "").replace(/[ \s]+/g, " ").trim();
const rpjob = (...args) => execFileSync(path.join(BACKEND, ".venv/Scripts/rpjob.exe"), args, { cwd: BACKEND, encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8", NO_COLOR: "1" } });
const dev = (route, body) => fetch(api + "/dev/" + route, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify(body) });

// The CVs the person uploads: the boards' sample as a Word file, and a newer one that has learnt GraphQL
function makeCvs() {
  const py = [
    "import sys",
    "from pathlib import Path",
    "from docx import Document",
    "text = Path('src/rpjob/api/cv_sample.txt').read_text(encoding='utf-8')",
    "newer = text.replace('• Wdrożenia na AWS', '• API w GraphQL dla aplikacji mobilnej.\\n• Wdrożenia na AWS').replace('Git, Linux, Tailwind', 'Git, Linux, Tailwind, GraphQL')",
    "for name, body in (('Moje_CV.docx', text), ('Moje_CV_v2.docx', newer)):",
    "    doc = Document()",
    "    for line in body.splitlines():",
    "        doc.add_paragraph(line)",
    "    doc.save(str(Path(sys.argv[1]) / name))",
  ].join("\n");
  execFileSync(path.join(BACKEND, ".venv/Scripts/python.exe"), ["-c", py, path.resolve(out)], { cwd: BACKEND });
}

(async () => {
  const mail = "ania@example.com";
  const invited = "nowa@example.com";
  fs.mkdirSync(out, { recursive: true });
  makeCvs();
  for (const email of [mail, invited, "rafal@example.com"]) {
    const r = await dev("forget", { email });
    if (r.status !== 204) throw new Error("The API's dev tools do not answer (" + r.status + "): is it running with DEV_TOOLS=true?");
  }
  // The walk asks for more codes than a person may in an hour: the counters start from nothing
  await dev("unlimit", {});
  rpjob("user-add", mail);

  const b = await chromium.launch({ executablePath: CH });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  // Nothing leaves the machine: the adverts' addresses are not opened
  await ctx.route(/nofluffjobs\.com/, (r) => r.abort());
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push("pageerror: " + e.message));
  p.on("console", (m) => { if (m.type() === "error" && !/net::ERR_|Failed to load resource/.test(m.text())) errs.push("console: " + m.text()); });
  // Every answer of the API that is a refusal, apart from the ones the walk asks for (nobody signed in; a wrong code; a file that is no CV)
  const refused = [];
  const asked = (r) => (r.status() === 401 && /\/api\/app$/.test(r.url())) || /\/auth\/email\/verify$/.test(r.url()) || (r.status() === 422 && /\/api\/cv(\?|$)/.test(r.url()));
  p.on("response", (r) => { if (r.url().includes("/api/") && r.status() >= 400 && !asked(r)) refused.push(r.status() + " " + r.request().method() + " " + new URL(r.url()).pathname); });
  const at = () => new URL(p.url()).pathname;
  // The offers' own address names the open offer: / or /offers/:id
  const isOffers = (path) => /^\/(offers\/\d+)?$/.test(path);
  // The saved search, as the filters' panel beside the field shows it on its second tab
  const wants = async () => {
    await p.locator(".of-top .o-want .o-wantb").click(); await p.waitForTimeout(250);
    await p.locator(".of-top .o-want [role=tab]").nth(1).click(); await p.waitForTimeout(250);
    const t = flat((await p.locator(".of-top .o-wantp").textContent()) || "");
    await p.keyboard.press("Escape"); await p.waitForTimeout(250);
    return t;
  };
  const text = async (sel) => flat(await p.locator(sel).first().innerText().catch(() => ""));
  const shot = (name) => p.screenshot({ path: path.join(out, name + ".png") });
  const signOut = async () => { await p.evaluate(() => fetch("/api/auth/logout", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}" })); };
  const signIn = async (address, done) => {
    if (await p.locator("#g-email").isEditable()) await p.fill("#g-email", address);
    await p.getByText("Wyślij kod").click();
    await p.waitForSelector("#g-code", { timeout: 8000 });
    await p.fill("#g-code", CODE);
    await p.getByText(done).waitFor({ timeout: 8000 });
    await p.waitForTimeout(900);
  };

  // 1. Nobody signed in: every place leads to the gate
  await p.goto(base + "/"); await p.waitForTimeout(700);
  ok(at() === "/login", "signed out, / leads to the gate", at());
  await p.goto(base + "/applications"); await p.waitForTimeout(500);
  ok(at() === "/login", "signed out, /applications leads to the gate", at());

  // 2. The gate: an address nobody invited gets a code screen like any other, and no way in; a wrong code is a wrong code
  await p.fill("#g-email", "obca@example.com");
  await p.getByText("Wyślij kod").click();
  await p.waitForSelector("#g-code", { timeout: 8000 });
  await p.fill("#g-code", CODE); await p.waitForTimeout(1800);
  ok(at() === "/login" && !(await p.getByText("Jesteś w środku").count()), "an address without an account does not get in", at());
  await p.getByText("Zmień adres").click(); await p.waitForTimeout(700);
  await p.fill("#g-email", mail);
  await p.getByText("Wyślij kod").click();
  await p.waitForSelector("#g-code", { timeout: 8000 });
  await p.fill("#g-code", "111111"); await p.waitForTimeout(1800);
  ok(!(await p.getByText("Jesteś w środku").count()), "a wrong code does not sign in", null);
  await p.fill("#g-code", CODE);
  await p.getByText("Upuść CV tutaj").waitFor({ timeout: 8000 });
  await p.waitForTimeout(900);
  await shot("w1-gate-in");
  ok(at() === "/start", "a new account has no CV: the gate goes straight on to Welcome", at());
  // The header shows the account as its initial; the address is the name of that link
  ok(((await p.locator("header .account").getAttribute("aria-label")) || "").includes(mail), "the header names the signed-in address", await text("header"));

  // 3. Guards of the first run
  await p.goto(base + "/analysis"); await p.waitForTimeout(500);
  ok(at() === "/start", "no CV yet: /analysis leads to Welcome", at());
  await p.goto(base + "/cv"); await p.waitForTimeout(500);
  ok(at() === "/start", "no CV yet: the tab CV leads to Welcome", at());

  // 4. The CV: a file that is no CV is refused in the app's words, a real one is read by the server
  await p.setInputFiles("input[type=file]", { name: "pusty.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(4096, 1) });
  await p.waitForTimeout(2500);
  ok(!(await p.getByText("Gotowe do analizy").count()), "a file that is not a PDF inside is not taken", await text(".w-wrap"));
  await shot("w2a-welcome-refused");
  await p.setInputFiles("input[type=file]", path.join(out, "Moje_CV.docx"));
  await p.getByText("Gotowe do analizy").waitFor({ timeout: 10000 });
  await p.waitForTimeout(900);
  await shot("w2-welcome-cv");
  await p.getByText("Analizuj CV").click(); await p.waitForTimeout(600);
  ok(at() === "/analysis", "the CV leads to the analysis", at());
  await p.getByText("Przeczytane w 2,4 s").waitFor({ timeout: 12000 });
  await p.waitForTimeout(1500);
  const work4 = await text(".a-work");
  ok(work4.includes("Moje_CV.docx"), "the analysis names the uploaded file", work4.slice(0, 120));
  ok(work4.includes("Rafał P.") && work4.includes("Acme Software"), "the sheet shows the CV's own text", work4.slice(0, 200));
  ok((await text("h1")).includes("Senior Fullstack Developer"), "the title lands on the CV's role", await text("h1"));
  ok(/Vue\.js/.test(work4) && work4.includes("Do potwierdzenia"), "the skill the reading is unsure of is asked about", null);

  // 5. One more technology ticked: the foot and the requirements follow
  await p.getByLabel("Szukam pracy w Node.js").click(); await p.waitForTimeout(300);
  ok((await text(".a-foot")).includes("React, TypeScript, Node.js"), "the foot lists the picked technologies", await text(".a-foot"));
  await shot("w3-analysis");
  await p.getByText("Dalej: czego szukasz").click(); await p.waitForTimeout(900);
  ok(at() === "/requirements", "on to the requirements", at());
  const sheet5 = await text(".a-sheet");
  ok(sheet5.includes("React lub TypeScript lub Node.js"), "the requirements start from the picked technologies", sheet5.slice(0, 160));
  ok(sheet5.includes("Fullstack, Frontend") && sheet5.includes("Senior") && sheet5.includes("Kraków") && sheet5.includes("angielski C1"), "and from what the CV said: roles, level, city, languages", sheet5);

  // 6. Back to the analysis after a reload (the server remembers), a pick taken away: the technologies start again, the rest of the walk stays
  await p.locator(".a-foot .w-b1").click(); await p.waitForTimeout(900); // Dalej: Stanowisko
  await p.goto(base + "/analysis");
  await p.getByText("Przeczytane w 2,4 s").waitFor({ timeout: 12000 });
  ok(await p.getByLabel("Nie szukam w Node.js").count() === 1, "the analysis remembers the picks across a reload", null);
  await p.getByLabel("Nie szukam w Node.js").click(); await p.waitForTimeout(300);
  await p.getByText("Dalej: czego szukasz").click(); await p.waitForTimeout(900);
  const sheet6 = await text(".a-sheet");
  ok(sheet6.includes("React lub TypeScript") && !sheet6.includes("Node.js"), "changed picks reach the requirements", sheet6.slice(0, 160));
  ok((await text(".a-foot")).includes("Punkt 2 z 8"), "the walk is where it was left", await text(".a-foot"));

  // 7. Not searched yet: the app's places lead back to the step reached
  await p.waitForTimeout(700);
  await p.goto(base + "/"); await p.waitForTimeout(600);
  ok(at() === "/requirements", "requirements under way: / leads to them", at());
  await p.goto(base + "/search"); await p.waitForTimeout(600);
  ok(at() === "/requirements", "nothing saved yet: /search leads to the requirements", at());

  // 8. The walk through the points, one changed on the way (remote only), then the search
  for (let i = 0; i < 12; i++) {
    const label = await text(".a-foot .w-b1");
    if (label.includes("Szukaj ofert")) break;
    if ((await text(".a-foot")).includes("Punkt 3 z 8")) ok((await text(".q-pane")).includes("Z CV: 9 lat od pierwszej pracy i „Senior” w tytule."), "the level's point says where the CV's level comes from", (await text(".q-pane")).slice(0, 160));
    if ((await text(".a-foot")).includes("Punkt 4 z 8")) {
      // Gdzie: switch hybrid and office off
      for (const name of ["hybrydowo", "w biurze"]) {
        const btn = p.locator(".q-pane button", { hasText: new RegExp("^" + name, "i") }).first();
        if (await btn.count()) await btn.click();
      }
      await p.waitForTimeout(250);
    }
    if ((await text(".a-foot")).includes("Punkt 8 z 8")) {
      const pane = await text(".q-pane");
      ok(pane.includes("Java") && !/\bSQL\b/.test(pane.replace(/MS SQL|PostgreSQL|MySQL|NoSQL/g, "")), "what to leave out is offered from the adverts' most named, without what the CV is close to", pane.slice(0, 300));
    }
    await p.locator(".a-foot .w-b1").click(); await p.waitForTimeout(450);
  }
  const sheet8 = await text(".a-sheet");
  ok((await text(".a-foot .w-b1")).includes("Szukaj ofert"), "all eight points seen: the button searches", await text(".a-foot"));
  await shot("w4-requirements");
  await p.getByText("Szukaj ofert").click(); await p.waitForTimeout(1200);
  ok(at() === "/search", "the search starts", at());
  const sheet9 = await text(".a-sheet");
  ok(sheet9.includes("Senior · React, TypeScript"), "the search sheet names the saved search", sheet9.slice(0, 80));
  const where = (sheet8.match(/Gdzie\s*(.*?)\s*(z CV\s*)?Stawka/) || [])[1];
  ok(!!where && sheet9.includes(where), "the search sheet says the saved place: " + where, sheet9.slice(0, 260));
  await p.waitForTimeout(2500);
  await shot("w5a-search-running");

  await p.getByText("Pomiń").click();
  await p.locator(".searching.is-done").waitFor({ timeout: 20000 });
  await p.waitForTimeout(2600);
  await shot("w5-search-done");
  const found = Number(((await text("a.s-cta")).match(/Zobacz ([\d\s ]+) ofert/) || [])[1]?.replace(/\D/g, ""));
  ok(found > 0, "the search leaves offers: " + found, await text("a.s-cta"));
  const sheetDone = await text(".a-sheet");
  ok(/1[\s ]?982/.test(sheetDone) || /\d{3,}/.test(sheetDone), "the sheet counts from all the adverts", sheetDone.slice(0, 200));
  await p.locator("a.s-cta").click(); await p.waitForTimeout(1500);
  ok(isOffers(at()), "the result leads to the offers", at());
  // The search is behind the button beside the title
  const head = await wants();
  ok(/React\s+lub\s+TypeScript/.test(head) && head.includes("Senior") && head.includes(where),"the offers say what is searched for", head.slice(0, 120));
  ok(flat(await text("h1")).includes("Dla Ciebie mamy " + found), "a first visit, with as many offers as the search left", await text("h1"));
  ok(/Sprawdzone .+\s+następne o \d+:\d\d/.test(await text(".of-end")), "the list says when the adverts were fetched", await text(".of-end"));
  await shot("w6-offers");

  // 10. From now on the app opens on the offers
  await p.goto(base + "/"); await p.waitForTimeout(900);
  ok(isOffers(at()), "a return opens on the offers", at());

  // 11. Aplikuj → the question → the application
  const title = await text(".of-sheet .o-title");
  await p.locator(".of-rows .o-row").nth(1).click(); await p.waitForTimeout(700);
  const picked = await text(".of-sheet .o-title");
  const [pop] = await Promise.all([ctx.waitForEvent("page"), p.locator(".of-bar a.o-go").click()]);
  await p.evaluate(() => window.dispatchEvent(new Event("blur")));
  await pop.close();
  await p.bringToFront();
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await p.locator(".has-ask").waitFor({ timeout: 4000 });
  await p.waitForTimeout(700);
  await shot("w7-ask");
  await p.getByText("Tak, wysłane").click(); await p.waitForTimeout(700);
  ok((await text(".of-qfoot")).includes("ma już kartkę w Aplikacjach"), "the queue's foot thanks for the answer", await text(".of-qfoot"));
  ok(title !== picked, "another offer was picked than the first", picked);
  await p.locator(".of-qfoot").getByText("Zobacz kartkę").click(); await p.waitForTimeout(1200);
  ok(at() === "/applications", "on to the applications", at());
  ok((await text("h1")).includes("W toku masz 1 aplikację"), "one application under way", await text("h1"));
  ok((await text(".a-sheet")).includes(picked), "its sheet is the offer the CV went to", (await text(".a-sheet")).slice(0, 120));
  // The tabs count the one under way; the export names since when (in its hint)
  const exportHint = (await p.locator(".t-ib[download]").getAttribute("title")) || "";
  ok(/W toku\s*1/.test(await text(".of-qfoot")) && /1 od \d+ \p{L}+/u.test(exportHint), "the list counts from today", `${(await text(".of-qfoot")).slice(0, 60)} | ${exportHint}`);
  await shot("w8-applications");

  // 12. A stage reached stays after a reload: it is the server's
  await p.locator(".of-bar .o-go").click(); await p.waitForTimeout(900);
  await p.reload(); await p.waitForTimeout(1500);
  ok(/rozmowa/i.test(await text(".of-rows")) && /Rozmowy/i.test(await text(".of-sht")), "the stage is kept across a reload, in its section", (await text(".of-rows")).slice(0, 120));

  // 13. The offers remember: the row says the CV went out, the opened one stays seen
  await p.goto(base + "/"); await p.waitForTimeout(1200);
  // The badge on its score says how far the application went (step 12 took it to the talks)
  const sentMark = (await p.locator(".of-rows .o-row .sc .bd.snt").evaluateAll((els) => els.map((e) => e.getAttribute("title")))).join(", ");
  ok(/rozmowa/.test(sentMark), "the offer's row says the CV went out, and how far it went", sentMark || null);
  // It sits in the section of the applications, and its sheet says when the CV went
  const sec = (name) => p.locator(".of-sec", { has: p.locator(".of-sht", { hasText: name }) });
  const sentHead = flat(await sec("Wysłane CV").locator(".of-sht").textContent());
  ok(/Wysłane CV\s*1/.test(sentHead), "the applications have their own section", sentHead);
  await sec("Wysłane CV").locator(".o-row").first().click(); await p.waitForTimeout(700);
  ok(/CV poszło dziś/.test(await text(".of-side")) && /Rozmowa/.test(await text(".of-side")), "beside the advert: when the CV went and how far it got", (await text(".of-side")).slice(0, 120));
  // A saved offer and the mail switch are the server's too
  await sec("Pozostałe").locator(".o-row").first().click(); await p.waitForTimeout(600);
  await p.locator(".of-bar").getByText("Zapisz", { exact: false }).first().click(); await p.waitForTimeout(400);
  await p.locator("button[role=switch]").click(); await p.waitForTimeout(900);
  await p.reload(); await p.waitForTimeout(1500);
  const savedHead = flat(await sec("Zapisane").locator(".of-sht").textContent());
  ok(/Zapisane\s*1/.test(savedHead), "a saved offer is kept across a reload", savedHead);
  ok((await p.locator("button[role=switch]").getAttribute("aria-checked")) === "false", "and so is the mail switch", await p.locator("button[role=switch]").getAttribute("aria-checked"));

  // 14. The tabs read the same account
  await p.goto(base + "/my-requirements"); await p.waitForTimeout(1200);
  ok(flat(await text("h1")).includes("Te wymagania dają " + found), "the requirements tab has nothing to save, and counts the same offers", await text("h1"));
  ok((await text(".a-sheet")).includes(where), "and shows the saved place", null);
  ok(/Ostatnie szukanie: (dziś|wczoraj|\d+ \p{L}+) o \d+:\d\d\. Z [\d\s ]+ ogłoszeń/u.test(await text(".a-sheet")), "and when it last searched", ((await text(".a-sheet")).match(/Ostatnie szukanie[^.]*\.[^.]*\./) || [""])[0]);
  await shot("w9-tab-requirements");
  await p.goto(base + "/cv"); await p.waitForTimeout(1500);
  const cvTxt = await text(".a-work");
  ok(cvTxt.includes("Moje_CV.docx"), "the CV tab names the file on record", cvTxt.slice(0, 100));
  ok(/W aplikacji od \d+ \p{L}+ · \d+ stron/u.test(cvTxt), "and the day it came", (cvTxt.match(/W aplikacji od[^·]*/) || [""])[0]);
  ok(cvTxt.includes("Czego brakuje") || cvTxt.includes("brakuje"), "and what the offers ask for that the CV lacks", null);
  await shot("w10-tab-cv");

  // 15. A newer CV in the tab: the server reads it, says what it changes; saved, it becomes the one on record
  await p.setInputFiles("input[type=file]", path.join(out, "Moje_CV_v2.docx"));
  await p.locator(".ph-new").waitFor({ timeout: 20000 });
  await p.waitForTimeout(1500);
  const diffTxt = await text(".a-work");
  ok(diffTxt.includes("Moje_CV_v2.docx") && diffTxt.includes("GraphQL"), "the newer CV is on the sheet, and what it adds is named", diffTxt.slice(0, 160));
  await shot("w10a-tab-cv-newer");
  await p.getByText("Zapisz i przelicz oferty").click(); await p.waitForTimeout(900);
  ok(at() === "/search-again", "saving the new CV searches again", at());
  await p.locator(".searching.is-done").waitFor({ timeout: 30000 });
  await p.goto(base + "/cv"); await p.waitForTimeout(1500);
  const cv2 = await text(".a-work");
  ok(cv2.includes("Moje_CV_v2.docx") && cv2.includes("GraphQL"), "the new CV is the one on record, with its reading", cv2.slice(0, 100));

  // 16. The sample account, then the first address again: each has its own
  await p.goto(base + "/demo");
  await p.waitForURL(base + "/", { timeout: 30000 }); await p.waitForTimeout(1800);
  // What counts as new depends on how fresh the adverts are: with none put up in the last three days the list opens whole
  const came = await p.evaluate(() => fetch("/api/offers", { credentials: "include" }).then((r) => r.json()).then((j) => j.offers.filter((o) => o.d < 3).length));
  ok((await text("h1")).includes("Dla Ciebie mamy"), "the sample account opens on the offers (" + came + " put up in the last three days)", await text("h1"));
  const newHead = flat(await p.locator(".of-sec").first().locator(".of-sht").textContent());
  ok(/^Nowe od ostatniej wizyty/.test(newHead), "as a return: the new ones since the last visit lead the list", newHead);
  ok(((await p.locator("header .account").getAttribute("aria-label")) || "").includes("rafal@example.com"), "under the sample address", await text("header"));
  await shot("w11-demo-offers");
  await p.goto(base + "/applications"); await p.waitForTimeout(1500);
  ok((await text("h1")).includes("W toku masz 6 aplikacji"), "with the sample's six applications under way", await text("h1"));
  await shot("w12-demo-applications");

  await signOut();
  await p.goto(base + "/login"); await p.waitForTimeout(600);
  await signIn(mail, "Jesteś w środku");
  await p.getByText("Przejdź do ofert").click(); await p.waitForTimeout(1500);
  ok(isOffers(at()), "the first address is past the first run", at());
  ok((await wants()).includes(where), "and has its own search back", (await text(".a-hero")).slice(0, 120));
  await p.goto(base + "/applications"); await p.waitForTimeout(1200);
  ok((await text("h1")).includes("1 aplikację"), "and its own one application", await text("h1"));

  // 17. An invitation, a third address: a new account starts at the CV. The link works once
  const link = (rpjob("invite", "--email", invited).match(/\/invite\/[\w-]+/) || [])[0];
  ok(!!link, "the command line makes an invitation link", link);
  await signOut();
  await p.goto(base + link); await p.waitForTimeout(900);
  await shot("w13-invitation");
  await signIn(invited, "Upuść CV tutaj");
  ok(at() === "/start", "an invitation leads to Welcome", at());
  await p.goto(base + "/"); await p.waitForTimeout(600);
  ok(at() === "/start", "and its account is empty", at());
  await signOut();
  await p.goto(base + link); await p.waitForTimeout(1200);
  ok(!(await p.locator("#g-email").count()) || !(await text("main")).includes("Zaproszenie dla"), "a used invitation does not open the door again", (await text("main")).slice(0, 160));
  await shot("w14-invitation-used");

  ok(refused.length === 0, "the API refused nothing the walk did not ask for", refused.slice(0, 8));
  ok(errs.length === 0, "no errors on the pages", errs.slice(0, 5));
  await b.close();
  // The walk's own accounts are taken away again; the sample account stays for looking at the app
  for (const email of [mail, invited]) await dev("forget", { email });
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("WALK CRASHED:", e.message.split("\n").slice(0, 6).join("\n")); process.exit(2); });
