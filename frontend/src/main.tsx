import "@/ui/base.css";

import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router";

import { load, useAccount, useOpened } from "@/account";
import { Failed } from "@/ui/Failed";
import { Frame } from "@/ui/Frame";
import { SavingNotice } from "@/ui/Saving";
import { AFTER_SIGN_IN, OLD_PATHS, PATHS } from "@/ui/Shell";
import { Unreachable } from "@/ui/Unreachable";

// Every view is its own chunk; each is built 1:1 from its board in design/boards
const Gate = lazy(() => import("@/views/Gate"));
const Welcome = lazy(() => import("@/views/Welcome"));
const Analysis = lazy(() => import("@/views/Analysis"));
const Requirements = lazy(() => import("@/views/Requirements"));
const Searching = lazy(() => import("@/views/Searching"));
const Offers = lazy(() => import("@/views/Offers"));
const Applications = lazy(() => import("@/views/Applications"));
const Account = lazy(() => import("@/views/Account"));
// The sample account, for looking at the app without walking the first run. Not in a production build
const Demo = import.meta.env.DEV ? lazy(() => import("@/demo")) : null;
// Starting over: the signed-in account with nothing of its own, back at the gate. Not in a production build either
const Reset = import.meta.env.DEV ? lazy(() => import("@/reset")) : null;

/** What a place needs before it opens: someone signed in, their CV, their saved search, or a search that has run */
type Need = "account" | "cv" | "search" | "ready";

/**
 * Sends a person where they belong when the place they ask for is not theirs yet: to the gate when nobody is signed in,
 * otherwise to the step of the first run they have reached. Once a search has run, the app opens on the offers.
 */
function Guard({ need, children }: { need: Need; children: React.ReactNode }) {
  const account = useAccount();
  const { pathname } = useLocation();
  if (!account) {
    // A link to one offer survives the sign-in: the offers open it afterwards (views/Offers.tsx)
    if (/^\/offers\/\d+$/.test(pathname)) {
      try {
        window.sessionStorage.setItem(AFTER_SIGN_IN, pathname);
      } catch {
        /* no storage: the list opens on its first offer */
      }
    }
    return <Navigate to={PATHS.gate} replace />;
  }
  if (need === "account") return children;
  if (!account.cv) return <Navigate to={PATHS.welcome} replace />;
  if (need === "cv") return children;
  if (!account.search) return <Navigate to={account.draft ? PATHS.requirements : PATHS.analysis} replace />;
  if (need === "search") return children;
  if (!account.searchedAt) return <Navigate to={PATHS.search} replace />;
  return children;
}

/** An invitation sent while the paths were Polish */
function OldInvite() {
  return <Navigate to={`/invite/${useParams().token ?? ""}`} replace />;
}

const root = createRoot(document.getElementById("root")!);

/** The views. They open anew when the account had to be read again behind them (a change the server refused) */
function Views() {
  const opened = useOpened();
  return (
    <Failed key={opened}>
      <Suspense fallback={null}>
        <Routes>
          {/* The door: sign in with a code from the mail, or open an invitation */}
          <Route path={PATHS.gate} element={<Gate entry="login" />} />
          <Route path="/invite/:token" element={<Gate entry="invite" />} />
          <Route path="/zaproszenie/:token" element={<OldInvite />} />
          {/* The first run: CV, analysis, requirements, the search */}
          <Route path={PATHS.welcome} element={<Guard need="account"><Welcome /></Guard>} />
          <Route path={PATHS.analysis} element={<Guard need="cv"><Analysis mode="start" /></Guard>} />
          <Route path={PATHS.requirements} element={<Guard need="cv"><Requirements mode="start" /></Guard>} />
          <Route path={PATHS.search} element={<Guard need="search"><Searching mode="start" /></Guard>} />
          {/* The app: the offers are its home; the tabs are the same views in their other mode */}
          <Route path={PATHS.offers} element={<Guard need="ready"><Offers /></Guard>} />
          {/* One offer's own address: the same list, that offer open */}
          <Route path="/offers/:id" element={<Guard need="ready"><Offers /></Guard>} />
          <Route path={PATHS.applications} element={<Guard need="ready"><Applications /></Guard>} />
          <Route path={PATHS.myRequirements} element={<Guard need="ready"><Requirements mode="app" /></Guard>} />
          <Route path={PATHS.cv} element={<Guard need="ready"><Analysis mode="app" /></Guard>} />
          <Route path={PATHS.searchAgain} element={<Guard need="ready"><Searching mode="app" /></Guard>} />
          {/* The account: open to anyone signed in, at any step */}
          <Route path={PATHS.account} element={<Guard need="account"><Account /></Guard>} />
          {Demo ? <Route path="/demo" element={<Demo />} /> : null}
          {Reset ? <Route path="/reset" element={<Reset />} /> : null}
          {OLD_PATHS.map(([from, to]) => (
            <Route key={from} path={from} element={<Navigate to={to} replace />} />
          ))}
          <Route path="*" element={<Navigate to={PATHS.offers} replace />} />
        </Routes>
      </Suspense>
    </Failed>
  );
}

// No StrictMode: its double mounting in development leaves motion components (React Bits) half-initialised.
// Production mounts once anyway.
const app = (
  <>
    {/* The background and the glass of the app's columns: one for all the views, so going between them nothing starts over */}
    <Frame />
    <BrowserRouter>
      <SavingNotice />
      <Views />
    </BrowserRouter>
  </>
);

/**
 * The app shows nothing until it knows who is signed in and has what is theirs (one answer, the offers a second one):
 * after that every view opens at once, with no state of waiting anywhere.
 */
/** The app's places are fetched ahead, so going to one never waits on its code with an empty page */
function ahead(): void {
  const all = () => {
    void import("@/views/Offers");
    void import("@/views/Applications");
    void import("@/views/Requirements");
    void import("@/views/Analysis");
    void import("@/views/Searching");
    void import("@/views/Account");
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(all, { timeout: 2500 });
  else setTimeout(all, 800);
}

function start(): void {
  load().then(
    () => {
      root.render(app);
      ahead();
    },
    () =>
      root.render(
        <BrowserRouter>
          <Unreachable
            onRetry={() => {
              root.render(null);
              start();
            }}
          />
        </BrowserRouter>,
      ),
  );
}
start();
