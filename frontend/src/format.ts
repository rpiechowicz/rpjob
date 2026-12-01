/** Polish numbers, plurals and the words the app uses for roles and levels. */

const NBSP = " ";

export function num(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

export function zl(n: number): string {
  return `${num(n)}${NBSP}zł`;
}

export function thousands(n: number): string {
  const k = n / 1000;
  return `${(Math.round(k * 10) / 10).toString().replace(".", ",")}${NBSP}tys.`;
}

/** [1, 2-4, 5+] forms: plural(3, ["oferta", "oferty", "ofert"]) */
export function plural(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (n === 1) return forms[0];
  if (b >= 2 && b <= 4 && (a < 12 || a > 14)) return forms[1];
  return forms[2];
}

export const ROLE_LABEL: Record<string, string> = {
  Data: "Data i AI",
  QA: "Tester / QA",
  Security: "Bezpieczeństwo",
  PM: "PM / Product",
  UX: "UX / UI",
  ERP: "ERP / SAP",
  Support: "Wsparcie IT",
};

export const roleLabel = (r: string) => ROLE_LABEL[r] ?? r;

export const NEIGHBOUR_LEVEL: Record<string, string> = { Junior: "Mid", Mid: "Senior", Senior: "Mid", Lead: "Senior" };

export function whereText(remote: boolean, onsite: boolean, cities: string[]): string {
  const parts = [remote ? "zdalnie" : "", onsite ? (cities.length ? cities.join(", ") : "każde miasto") : ""].filter(Boolean);
  return parts.join(" lub ") || "nigdzie";
}

export function payText(minPay: number): string {
  return minPay ? `od ${zl(minPay)}` : "bez limitu";
}

const time = new Intl.DateTimeFormat("pl-PL", { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short" });

export function fetchedText(lastIso: string | null, nextIso: string): string {
  const next = time.format(new Date(nextIso));
  if (!lastIso) return `Pierwsze pobranie o ${next}`;
  const last = new Date(lastIso);
  const today = new Date().toDateString() === last.toDateString();
  return `Pobrane ${today ? "dziś" : day.format(last)} o ${time.format(last)}, kolejne o ${next}`;
}

export function whenText(iso: string | null): string {
  if (!iso) return "jeszcze nie otwarte";
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `otwarte dziś o ${time.format(d)}`;
  if (d.toDateString() === y.toDateString()) return `otwarte wczoraj o ${time.format(d)}`;
  return `otwarte ${day.format(d)}`;
}
