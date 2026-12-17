# Building a view from its board

The boards in `design/boards/*.dc.html` are the spec. The owner accepted them on a design canvas; the app must match them 1:1:
same markup structure, same texts (Polish, with diacritics), same sizes, colours, states and, above all, the same motion.
Do not redesign, simplify, "improve" or leave states out.

One thing the boards draw that the app does not have: the page footer (the mark, "Prywatnie, na zaproszenie.", the year).
The owner took it out of the app; do not bring it back from a board.

## How a board is written
One file = `<helmet><style>` (CSS), a template (`{{holes}}`, `<sc-if value>`, `<sc-for list as>`, `onClick="{{fn}}"`, `ref="{{fn}}"`)
and a logic class (`class Component extends DCLogic`, React-like: `state`, `setState`, `componentDidMount/Update`, `renderVals()` returns the holes).
Constants such as `MODE`, `START_*`, `HOLD` only pick a state for a copy on the canvas; in the app they become props or real state.
Sample data in a board (a CV, offers, applications) shows the shape of what the server sends; the app shows the real thing.

## Rules for the React code
- React 19, TypeScript strict (`noUnusedLocals`, `noUnusedParameters`), function components and hooks, no class components, no new dependencies.
- A view lives in `frontend/src/views/<Name>.tsx` (default export, already routed in `src/main.tsx`) plus a folder
  `frontend/src/views/<name>/` for its parts, its CSS (`<name>.css`, imported by the view) and its data (`data.ts`).
- Shared code is in `frontend/src/ui/`: `base.css` (rules common to the boards: do not repeat them in the view's CSS),
  `Shell.tsx` (`Page`, `StepsBar`, `Tick`, `Arrow`, `PATHS`), `Title.tsx` (`Title`, `Pill`, `Lead`: the animated title), `format.ts`.
  **Do not edit `src/ui/*`, `src/main.tsx` or another view's files.** If something shared is missing or wrong, work around it inside your view and say so in your report.
- Copy the board's CSS for the view into `<name>.css` rule for rule (minus what `base.css` already has), keeping class names, media queries,
  keyframes and the reduced-motion block. Inline styles of the template become inline `style={{…}}` or classes; values must not change.
- Motion is the point. Keep every transition, keyframe, delay and minimum time of the board. Where the board restarts an animation by
  alternating keyframe names (`…A` / `…B`), do the same or use a changing `key`. Nothing may pop in or flash by.
- All data access goes through `views/<name>/data.ts`, which reads and changes the account (`@/account`). A component never fetches.
  The API is spoken to in `src/server.ts` only; besides `account.ts`, four `data.ts` files call it: the gate (codes), Welcome and
  Analysis (a CV's upload), Searching (the search's run), Offers (an open offer's whole description, `GET /offers/{id}/about`).
- Links between views use `PATHS` from `@/ui/Shell` and `<Link>` from `react-router`.
- Comments say why, in plain English. No leftovers, no TODO piles.

## What the views share
- `frontend/src/account.ts` is the one place the views meet: who is signed in, the CV on file as the server read it, the
  picks of the analysis, the requirements (draft, saved search, the walk), the offers the search left and the marks on them,
  the applications. All of it is the server's (`GET /api/app`, `GET /api/offers`). It is read once, before the app renders
  anything (`load()` in `main.tsx`), so every view opens at once and no view has a state of waiting. A change goes through
  `update(patch)`: seen here right away, sent to the server behind it, one write after another (`settled()` waits for them).
  A write the server cannot be reached for is tried again until it can be, the ones behind it waiting; one the server
  refuses is given up and the account is read again, the views opening anew on it. `settled()` rejects in both cases.
  A view reaches the account only through its own `data.ts`.
- Nothing is the boards' sample any more, except what happened in the applications of the sample account
  (`sampleApplications`, for /demo): the adverts they went to are the best matches the server has.
  The small dictionaries (roles, levels, cities, languages) are the app's own, as on the board; the technology names come
  from the server, the ones adverts name most often first.
- `src/main.tsx` guards the routes: nobody signed in → the gate; no CV → Welcome; requirements not searched yet → the step
  reached; once a search has run, `/` is the offers. The server counts a search as run when it is asked for; the page
  that asked says so when its showing ends.
- The Searching view starts before the server's answer is in, on the number of adverts the app already has, and plans the
  rest of its run when the answer comes (`views/searching/data.ts`: `openField`, `plan`). A late answer makes the adverts
  wait; it must never make anything jump.
- `/demo` (development build only; the API needs `DEV_TOOLS=true`) makes the sample account on the local server and signs it
  in past the first run: a return after three days with applications under way; `/demo?stan=nowe` is the moment after the
  first search. It is made anew on every visit.
- `/reset` (same conditions) sets the signed-in account back to its first day (no CV, no search, no marks, no applications),
  signs it out and opens the gate, so the whole path can be walked from zero with one's own address; `/reset?zostan`
  keeps it signed in and opens Welcome.
- Not designed yet, so provisional where the real backend needed them: the screen for a server that cannot be reached
  (`ui/Unreachable.tsx`), also shown when a view cannot be drawn or loaded (`ui/Failed.tsx`, the one class
  component: React catches a render's error no other way), the line that says a change is not saved yet or was refused
  (`ui/Saving.tsx`), the gate's words for "too many tries" and "no connection", the line in the CV tab's foot when a
  newer file is refused, a search that leaves nothing.

## Checking your work
- Everything running, with one command: `node dev.cjs you@example.com` (the database, the API and the worker in Docker, the API
  restarting on a change; the frontend on Vite, opened in the browser; sign in with the code 000000, or open `/demo`).
- The whole flow as a new person against the local backend, with assertions: `node design/tools/walk.cjs <port> <out dir>`
  (gate → CV → analysis → requirements → search → offers → application → tabs → a newer CV → the sample account → an
  invitation). It needs the API running with `DEV_LOGIN_CODE=000000` and `DEV_TOOLS=true` (the repo's `.env`); it makes
  its own accounts at example.com and takes them away again. Run it after touching `account.ts`, a `data.ts`, the routes
  or the API. `design/tools/shoot.cjs` and `step.cjs` open the sample account first.
- The backend: `cd backend && .venv/Scripts/python -m pytest tests -q` (`.venv/bin/python` outside Windows; needs the Postgres of `docker compose up -d db`).
- Types: `cd frontend && npx tsc -b --noEmit` (other views are being built at the same time: only errors in your files are yours).
- The running view: `cd frontend && npx vite --port <your port> --strictPort` and open your route.
- Screenshots: the tools in `design/tools` find Playwright and a browser themselves (`env.cjs`: an installed `playwright`,
  else the copy on the owner's Windows machine; `PLAYWRIGHT_DIR` and `CHROME_PATH` name others). A script of your own:
  `const { chromium, chrome } = require("./design/tools/env.cjs"); const b = await chromium.launch({ executablePath: chrome });` …
- The board itself, for side-by-side comparison (`$PW` = the folder of playwright-core, `$CH` = the browser's program):
  `node design/boards/render.cjs "$PW" "$CH" design/boards/<Board>.dc.html <out dir> t_fold t_phone`
  (`t_fold` = 1440×900 screenshot, `t_phone` = 390-wide strip, `t_tall` = tall desktop; read the PNGs with the Read tool).
- Compare at 1440 and at 390 wide, in every state the board has, and walk the interactions. Fix differences before reporting.
