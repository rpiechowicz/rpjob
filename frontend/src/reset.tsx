import { useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { getAccount, load, settled, signOut } from "@/account";
import { api } from "@/server";
import { PATHS } from "@/ui/Shell";

/**
 * Starting over, in the development build (the owner, 2026-12-01: "daj mi opcje zerowania stanu abym mogl cala sciezke
 * od zera zrobić"). /reset takes everything of its own from the signed-in account (CV, the walk through the first run,
 * the search, the marks on offers, the applications), signs it out and opens the gate: the whole path, from the code on.
 * /reset?zostan keeps the account signed in and opens Welcome, the first step after the gate.
 *
 * The account itself stays, so the same address signs in again. Needs DEV_TOOLS=true in the API's environment.
 */
async function startOver(stay: boolean): Promise<string> {
  if (!getAccount()) return PATHS.gate;
  // Whatever the views were still writing lands first, so nothing of the old state arrives after the reset
  await settled();
  await api.post("/dev/reset");
  if (stay) {
    await load();
    return PATHS.welcome;
  }
  signOut();
  return PATHS.gate;
}

export default function Reset() {
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    startOver(query.has("zostan")).then(
      (to) => navigate(to, { replace: true }),
      (e: unknown) => {
        console.error("rpjob: the account could not be reset (is DEV_TOOLS on?)", e);
        navigate(PATHS.offers, { replace: true });
      },
    );
  }, [navigate, query]);
  return null;
}
