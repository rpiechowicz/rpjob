// Starts everything for working on rpjob, with one command:  node dev.cjs [your@address] [--fetch]
//   - the database, the API and the worker in Docker (the API restarts when backend/src changes),
//   - the frontend on this machine (Vite: a change shows in the browser at once), opened in the browser.
// your@address: an account is made for it if there is none; sign in with it and the code 000000.
// --fetch: fetch the offers from No Fluff Jobs now, in the background (the first time takes long).
// Without an address: http://localhost:5173/demo opens the sample account.
const { spawnSync, spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const FRONTEND = path.join(ROOT, "frontend");
const API = "http://127.0.0.1:8010/api/health";
const args = process.argv.slice(2);
const email = args.find((a) => a.includes("@"));
const compose = ["compose", "-f", "docker-compose.yml", "-f", "docker-compose.dev.yml", "--profile", "full"];
// npm and npx are scripts on Windows: they need the shell to be run
const shell = process.platform === "win32";

function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: "inherit", shell: false, ...opts });
  if (r.error) throw new Error(`${cmd} could not be run: ${r.error.message}`);
  return r.status;
}

async function up(url, seconds) {
  for (let i = 0; i < seconds; i++) {
    try {
      if ((await fetch(url)).ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

(async () => {
  if (run("docker", ["info"], { stdio: "ignore" }) !== 0) throw new Error("Docker is not running: start Docker Desktop first");
  console.log("\n[1/3] The database, the API and the worker (Docker)…");
  if (run("docker", [...compose, "up", "-d", "--build"]) !== 0) throw new Error("docker compose could not start the backend");
  if (!(await up(API, 90))) throw new Error("The API did not come up: docker compose logs api");
  if (email) {
    // Says so itself when the account is already there
    run("docker", [...compose, "exec", "-T", "api", "rpjob", "user-add", email]);
  }
  if (args.includes("--fetch")) {
    console.log("Fetching the offers in the background (docker compose logs -f api shows how far it is)…");
    run("docker", [...compose, "exec", "-d", "api", "rpjob", "fetch"]);
  }

  console.log("\n[2/3] The frontend's packages…");
  const lock = path.join(FRONTEND, "package-lock.json");
  const installed = path.join(FRONTEND, "node_modules", ".package-lock.json");
  if (!fs.existsSync(installed) || fs.statSync(installed).mtimeMs < fs.statSync(lock).mtimeMs) {
    if (run("npm", ["install", "--no-audit", "--no-fund"], { cwd: FRONTEND, shell }) !== 0) throw new Error("npm install failed");
  } else console.log("up to date");

  console.log("\n[3/3] The frontend (Vite). Ctrl+C stops it; the backend stays up (docker compose --profile full down stops it).");
  console.log(email ? `Sign in as ${email} with the code 000000.` : "No address given: the sample account is at http://localhost:5173/demo");
  const vite = spawn("npx", ["vite", "--open", email ? "/" : "/demo"], { cwd: FRONTEND, stdio: "inherit", shell });
  vite.on("exit", (code) => process.exit(code ?? 0));
})().catch((e) => {
  console.error("\n" + e.message);
  process.exit(1);
});
