/** The API's shapes and calls (FastAPI under /api; Vite proxies it locally). */

export type Draft = {
  techs: string[];
  techs_all: boolean;
  roles: string[];
  levels: string[];
  remote: boolean;
  onsite: boolean;
  cities: string[];
  min_pay: number;
  no_pay: boolean;
  contracts: string[];
  notify: boolean;
};

export const EMPTY_DRAFT: Draft = {
  techs: [],
  techs_all: false,
  roles: [],
  levels: [],
  remote: true,
  onsite: true,
  cities: [],
  min_pay: 0,
  no_pay: false,
  contracts: [],
  notify: true,
};

export type Named = { name: string; count: number };
export type Step = "all" | "tech" | "role" | "level" | "where" | "pay" | "contract";

export type Preview = {
  base: number;
  excluded: number;
  total: number;
  new: number;
  companies: number;
  remote_share: number | null;
  median_top: number | null;
  name: string;
  funnel: { key: Step; count: number }[];
  facets: {
    techs: Named[];
    roles: (Named & { base: number })[];
    levels: Named[];
    remote: number;
    onsite: number;
    cities: Named[];
    pay_bins: { from: number; count: number }[];
    no_pay: number;
    contracts: { b2b: number; uop: number };
  };
  hint: { key: string; label: string; patch: Partial<Draft>; count: number } | null;
};

export type SavedSearch = Draft & {
  id: number;
  name: string;
  count: number;
  new: number;
  last_viewed_at: string | null;
  updated_at: string | null;
};

export type Skill = { name: string; have: boolean; focus: boolean };

export type OfferCard = {
  id: number;
  title: string;
  company: { id: number; name: string; logo: string | null; size: string | null; agency: boolean };
  role: string;
  seniority: string[];
  score: number;
  mode: "remote" | "hybrid" | "office";
  remote_days: number | null;
  cities: string[];
  pay: {
    b2b_min: number | null;
    b2b_max: number | null;
    uop_min: number | null;
    uop_max: number | null;
    kind: "b2b" | "uop" | "both" | null;
    hourly: { min: number | null; max: number | null; given: boolean } | null;
  };
  must: Skill[];
  missing: string[];
  status: string;
  posted_at: string | null;
  first_seen_at: string | null;
  days_left: number | null;
  url: string | null;
  fresh: boolean;
};

export type OfferList = {
  search: { id: number; name: string } | null;
  items: OfferCard[];
  total: number;
  counts: Record<"all" | "new" | "saved" | "sent", number>;
  focus: string[];
};

export type Meta = {
  last_fetch: string | null;
  fetching: boolean;
  next_fetch: string;
  active_offers: number;
  companies: number;
};

/** [start, end, kind]: kind is "date", "lang", "city" or "tech:<name>" */
export type Mark = [number, number, string];
export type CvLine = { text: string; bullet: boolean; label?: boolean; marks: Mark[] };
export type CvEntry = { role: string; company: string; location?: string; dates: string; months: number; skills: string[]; weak?: string[]; lines: CvLine[] };
export type CvSection = { key: string; title: string; lines: CvLine[]; entries: CvEntry[] };
export type CvWhere = { company: string; role: string; dates: string; months: number; how: "named" | "implied"; via?: string | null };
export type CvSkill = {
  name: string;
  months: number;
  named_months?: number;
  years: number;
  sources: string[];
  implied_by?: string[];
  last: string;
  current: boolean;
  group?: string;
  listed_in?: string[];
  where?: CvWhere[];
};
export type CvPhrase = { key: string; name: string; sources: string[] };
export type CvCheck = { key: string; names: string[]; why: string; years: number; sources?: string[] };

export type CvAnalysis = {
  file: { name: string; pages: number; chars: number };
  person: { name: string; title: string; city: string | null };
  header: CvLine[];
  sections: CvSection[];
  skills: CvSkill[];
  no_dates: string[];
  no_dates_info?: { name: string; group: string; listed_in: string[] }[];
  competences?: CvPhrase[];
  domains?: CvPhrase[];
  weak?: { name: string; sources: string[] }[];
  checks: CvCheck[];
  positions: number;
  first_job: string | null;
  total_years: number;
  since_first_years: number;
  level: string | null;
  level_from?: "title" | "role" | "years" | null;
  stated_years?: number | null;
  level_why: string;
  roles: string[];
  languages: { code: string; name: string; level: string }[];
  city: string | null;
  focus: string[];
  steps: { label: string; detail: string }[];
};

export type Cv = { filename: string; size: number; pages: number; uploaded_at: string | null; applied_at: string | null; analysis: CvAnalysis };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      detail = (await res.json()).detail ?? detail;
    } catch {
      /* not JSON */
    }
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return res.json() as Promise<T>;
}

export const api = {
  meta: () => call<Meta>("/meta"),
  /** The user's CV, or null if there is none yet */
  cv: async () => {
    const res = await fetch("/api/cv");
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(res.statusText);
    return (await res.json()) as Cv;
  },
  applyCv: (body: { focus: string[]; checks: Record<string, "add" | "skip"> }) =>
    call<{ search_id: number; skills: number }>("/cv/apply", { method: "POST", body: JSON.stringify(body) }),
  preview: (d: Draft) => call<Preview>("/searches/preview", { method: "POST", body: JSON.stringify(d) }),
  searches: () => call<{ items: SavedSearch[] }>("/searches"),
  search: (id: number) => call<SavedSearch>(`/searches/${id}`),
  saveSearch: (d: Draft) => call<SavedSearch>("/searches", { method: "POST", body: JSON.stringify(d) }),
  updateSearch: (id: number, d: Draft) => call<SavedSearch>(`/searches/${id}`, { method: "PUT", body: JSON.stringify(d) }),
  deleteSearch: (id: number) => call<{ ok: boolean }>(`/searches/${id}`, { method: "DELETE" }),
  viewed: (id: number) => call<{ ok: boolean }>(`/searches/${id}/viewed`, { method: "POST" }),
  offers: (params: URLSearchParams) => call<OfferList>(`/offers?${params}`),
  setStatus: (id: number, status: string) =>
    call<{ status: string }>(`/offers/${id}/status`, { method: "POST", body: JSON.stringify({ status }) }),
};

export function draftOf(s: SavedSearch): Draft {
  return {
    techs: s.techs,
    techs_all: s.techs_all,
    roles: s.roles,
    levels: s.levels,
    remote: s.remote,
    onsite: s.onsite,
    cities: s.cities,
    min_pay: s.min_pay,
    no_pay: s.no_pay,
    contracts: s.contracts,
    notify: s.notify,
  };
}

export function sameDraft(a: Draft, b: Draft): boolean {
  const key = (d: Draft) =>
    JSON.stringify([
      [...d.techs].map((t) => t.toLowerCase()).sort(),
      d.techs_all,
      [...d.roles].sort(),
      [...d.levels].sort(),
      d.remote,
      d.onsite,
      [...d.cities].sort(),
      d.min_pay,
      d.no_pay,
      [...d.contracts].sort(),
    ]);
  return key(a) === key(b);
}

/** Upload with progress (fetch has none): resolves with the analysed CV, rejects with the API's message */
export function uploadCv(file: File, onProgress: (pct: number) => void): Promise<Cv> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/cv");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as Cv);
      else reject(new Error((body as { detail?: string } | null)?.detail ?? "Nie udało się wgrać pliku"));
    };
    xhr.onerror = () => reject(new Error("Brak połączenia z serwerem"));
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}
