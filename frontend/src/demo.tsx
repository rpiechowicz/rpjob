import { useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { getOffers, load, settled, update } from "@/account";
import { api } from "@/server";
import { PATHS } from "@/ui/Shell";
import { sampleApplications } from "@/views/applications/data";
import type { Marks } from "@/views/offers/data";
import { startSearch } from "@/views/requirements/data";

/**
 * The sample account of the development build: the boards' person, already past the first run, so the app's views
 * can be looked at without walking it. /demo opens a return after three days, with applications under way;
 * /demo?stan=nowe opens the moment right after the first search.
 *
 * The account is a real one on the local server (its dev tools make it, with the sample CV, and sign it in); what
 * follows are the same calls a person's clicks would make. Needs DEV_TOOLS=true in the API's environment.
 */

const EMAIL = "rafal@example.com";
// The return of the boards: the last visit was three days ago, fourteen of the older offers were read then, two saved
const AWAY_DAYS = 3;
const READ_BEFORE = 14;
const SAVED_BEFORE = [1, 6];

async function openSample(fresh: boolean): Promise<void> {
  // A new sample account every time: whatever was clicked in the last one is gone
  await api.post("/dev/demo", { email: EMAIL });
  await load();

  // The first run, as walked without changing anything: the search is what the CV said
  const search = startSearch();
  update({ picks: search.techs.slice(), draft: search, seed: search.techs.slice(), sel: 7, done: { 0: true, 1: true, 2: true, 3: true, 4: true, 5: true, 6: true, 7: true }, search });
  await settled();
  await api.post("/search/run");
  await load();
  if (fresh) return;

  const marks: Marks = { seen: {}, saved: {}, gone: {}, sent: {} };
  const old = getOffers().filter((o) => o.d >= AWAY_DAYS);
  old.slice(0, READ_BEFORE).forEach((o) => (marks.seen[o.id] = true));
  SAVED_BEFORE.forEach((i) => {
    if (old[i]) marks.saved[old[i].id] = true;
  });
  // The sample's CVs went to the best matches of the search: adverts the server has, whichever they are
  const applications = sampleApplications(getOffers());
  // An advert a CV went to was opened, and says so on its row
  applications.forEach((a) => {
    marks.seen[Number(a.id)] = true;
    marks.sent[Number(a.id)] = true;
  });
  update({ marks, applications });
  await settled();
  // The search ran and the list was last opened three days ago
  await api.post("/dev/age", { days: AWAY_DAYS });
  await load();
}

export default function Demo() {
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    openSample(query.get("stan") === "nowe").then(
      () => navigate(PATHS.offers, { replace: true }),
      (e: unknown) => {
        console.error("rpjob: the sample account could not be opened (is DEV_TOOLS on?)", e);
        navigate(PATHS.gate, { replace: true });
      },
    );
  }, [navigate, query]);
  return null;
}
