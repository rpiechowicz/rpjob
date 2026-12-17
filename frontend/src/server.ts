/**
 * The one place that talks to the API. Everything is JSON under /api; the session is a cookie the server sets,
 * so no view ever holds a token. Locally Vite passes /api on to uvicorn; in production VITE_API_URL names the API.
 */

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";

/** What the server said no to. `status` 0: it could not be reached at all */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** The server's own words, when it gave any (the CV routes answer in the app's language) */
    readonly detail: string,
  ) {
    super(detail || (status ? `HTTP ${status}` : "The server cannot be reached"));
    this.name = "ApiError";
  }
}

// A session that ended on the server (signed out elsewhere, a month unused) ends here too
let signedOut: (() => void) | null = null;
export function onSessionEnd(fn: () => void): void {
  signedOut = fn;
}

function failure(status: number, body: unknown, path: string): ApiError {
  const detail = body && typeof body === "object" && typeof (body as { detail?: unknown }).detail === "string" ? (body as { detail: string }).detail : "";
  if (status === 401 && !path.startsWith("/auth/")) signedOut?.();
  return new ApiError(status, detail);
}

type More = { signal?: AbortSignal; keepalive?: boolean };

async function call<T>(method: string, path: string, body?: unknown, more: More = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method,
      credentials: "include",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: more.signal,
      keepalive: more.keepalive,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, "");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // An answer with no JSON in it: the status says enough
  }
  if (!res.ok) throw failure(res.status, data, path);
  return data as T;
}

export const api = {
  get: <T>(path: string, more?: More) => call<T>("GET", path, undefined, more),
  post: <T = void>(path: string, body: unknown = {}, more?: More) => call<T>("POST", path, body, more),
  put: <T = void>(path: string, body: unknown, more?: More) => call<T>("PUT", path, body, more),
  del: <T = void>(path: string, more?: More) => call<T>("DELETE", path, undefined, more),
};

/** The address of something the browser fetches itself (a file to download) */
export function apiUrl(path: string): string {
  return `${BASE}/api${path}`;
}

/** Sends a file as a form's field "file". `onSent`: how much of it has left the browser, 0–100 */
export function sendFile<T>(path: string, file: File, onSent: (pct: number) => void, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const form = new FormData();
    form.append("file", file);
    xhr.open("POST", `${BASE}/api${path}`);
    xhr.withCredentials = true;
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onSent(Math.round((e.loaded / e.total) * 100));
    };
    xhr.upload.onload = () => onSent(100);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response as T);
      else reject(failure(xhr.status, xhr.response, path));
    };
    xhr.onerror = () => reject(new ApiError(0, ""));
    xhr.onabort = () => reject(new DOMException("Upload aborted", "AbortError"));
    if (signal.aborted) {
      reject(new DOMException("Upload aborted", "AbortError"));
      return;
    }
    signal.addEventListener("abort", () => xhr.abort());
    xhr.send(form);
  });
}

/* What the server sends, as it sends it. The views have their own shapes; `account.ts` turns one into the other. */

/** A piece of a CV's line: plain text, or a find the rules marked (`n`: the technology's name in the dictionary) */
export type CvPiece = { t: string; k?: "tech" | "ask" | "date" | "lang" | "city" | "level"; n?: string };
export type CvLine = { dot: boolean; label: boolean; p: CvPiece[] };
export type CvSkill = {
  name: string;
  months: number;
  years: string;
  now: boolean;
  where: { company: string; dates: string; length: string; via: string }[];
  listed: boolean;
  last: string;
  /** How much of it counts in an offer's score, 0–1 (missing in an account saved before the server sent it) */
  credit?: number;
  /** How the reading knows it: at a job ("job"), only through another it implies ("via", `of` names it), from the position's
      title or the employer's field; listed with the person's own years ("stated", `of` = "5 lat"), their rating ("rated",
      `of` = good | advanced, or "basic"), a certificate ("cert", `of` names it), or only in a list ("listed") */
  source?: { kind: "job" | "via" | "title" | "domain" | "stated" | "rated" | "basic" | "cert" | "listed"; of: string };
};
export type CvCheck = { key: string; names: string[]; why: string; years: number };
export type CvProfile = {
  name: string;
  years: number;
  since_first: number;
  since: string;
  positions: number;
  level: string;
  level_from: string;
  level_by_years: string;
  roles: string[];
  city: string;
  languages: { code: string; name: string; level: string; n: number }[];
  /* What the reading tells besides (missing in an account saved before the server sent it) */
  /** Years of all work, IT or not; `years` is the IT ones */
  years_all?: number;
  positions_it?: number;
  /** Where the roles come from: the positions' titles or the technologies used */
  roles_from?: "titles" | "stack" | "";
  education?: { degree: "magister" | "inżynier" | "licencjat" | "technik" | "doktor"; field: string; school: string; end: number; ongoing: boolean } | null;
  certs?: { name: string; year: number }[];
  team?: { size: number; led: boolean } | null;
  contract?: "b2b" | "uop" | "uz" | "";
  contract_at?: string;
  links?: { kind: string; url: string }[];
};
/** A CV as the rules read it (rpjob.services.reading.view) */
export type CvView = {
  file: { name: string; kind: "PDF" | "DOCX"; pages: number; bytes: number; at: number };
  role: string;
  head: { name: string; lines: CvLine[] };
  rules: { label: string; detail: string }[];
  paper: { title: string; items: { role?: string; company?: string; dates?: string; lines: CvLine[] }[] }[];
  skills: CvSkill[];
  checks: CvCheck[];
  profile: CvProfile;
  beyond: string[];
  /** What the CV says the person is only learning (never counted), and the tools it lists that the dictionary does not know */
  learning?: string[];
  unknown?: string[];
  /** What the requirements start from; `near`: general names ("SQL") the CV shows work with without using them */
  facts: { techs: string[]; roles: string[]; level: string; city: string; langs: Record<string, number>; near: string[] };
};

export type CvDiff = {
  lines: { kind: "new" | "years" | "gone" | "fact"; name: string; what: string; detail: string }[];
  fresh: Record<string, string>;
  note: string;
  same: string;
};

/** A requirement that holds adverts back: letting it alone go would bring `more` of them */
export type Loosen = { key: string; more: number };

export type Gaps = { offers: number; items: { name: string; offers: number; required: number; have: string }[] };

export type ServerSearch = {
  techs: string[];
  all: boolean;
  roles: string[];
  levels: string[];
  remote: boolean;
  hybrid: boolean;
  office: boolean;
  cities: string[];
  minPay: number;
  noPay: boolean;
  contracts: string[];
  langs: Record<string, number>;
  excl: string[];
};

export type ServerApplication = {
  id: string;
  offer: unknown;
  reach: 0 | 1 | 2;
  d: [string, string | null, string | null];
  closed: string;
  dc: string | null;
  next: string;
  term: string;
  short: string;
  when: string;
  note: string;
  ev: [string, string, string][];
};

export type ServerState = {
  user: { email: string; name: string | null };
  cv: CvView | null;
  flow: { picks?: string[] | null; checks?: Record<string, boolean>; draft?: unknown; seed?: string[] | null; sel?: number; done?: Record<string, boolean> };
  search: ServerSearch | null;
  searchedAt: number;
  seenAt: number;
  notify: boolean;
  last: { left: number; of: number } | null;
  marks: { seen: number[]; saved: number[]; gone: number[] };
  applications: ServerApplication[];
  fetch: { lastAt: number; nextAt: number };
  adverts: number;
  techs: string[];
};

export type SearchRun = { source: string; funnel: number[]; scores: number[]; companies: number; remotePct: number };
