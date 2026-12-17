/** The Welcome view's data: the roles of the title, the texts of the notes and steps, and the CV upload. */

import { take, update } from "@/account";
import { ApiError, type CvView, sendFile } from "@/server";

/** The roles the title's pill goes through, in the board's order */
export const ROLES = [
  "Senior Fullstack",
  "Network Engineer",
  "Frontend Developer",
  "DevOps Engineer",
  "Administrator sieci",
  "Data Engineer",
  "Cloud Architect",
  "QA Engineer",
  "Security Analyst",
  "Backend Developer",
  "Mobile Developer",
  "Data Scientist",
  "SAP Consultant",
  "Embedded Developer",
  "Scrum Master",
];

/** How long one role stays in the pill */
export const ROLE_MS = 2600;

export type Note = { id: string; title: string; items: string[]; foot: string };

export const NOTES: { left: Note; right: Note } = {
  left: {
    id: "w-n1",
    title: "Co z niego odczytamy",
    items: ["Technologie z latami pracy", "Poziom i stanowiska", "Języki i miasto"],
    foot: "Wszystko poprawisz w następnym kroku.",
  },
  right: {
    id: "w-n2",
    title: "Co się z nim dzieje",
    items: ["Zostaje w rpjob, nie trafia do firm", "Czytamy je regułami, bez AI", "Usuniesz je jednym kliknięciem"],
    foot: "Aplikujesz zawsze na stronie ogłoszenia.",
  },
};

export type Step = { n: string; title: string; text: string };

export const STEPS: Step[] = [
  { n: "01", title: "Twoje CV", text: "PDF albo DOCX. Wgrywasz raz, potem tylko poprawiasz to, co trzeba." },
  { n: "02", title: "Analiza", text: "Słownik technologii, lata z dat w doświadczeniu, poziom ze stanowisk." },
  { n: "03", title: "Wymagania", text: "Ustawiasz, czego szukasz: stanowisko, tryb pracy, umowa i stawka." },
  { n: "04", title: "Oferty", text: "Każda oferta z oceną 0–10 i powodem. Nowe codziennie po pobraniu o 18:00." },
];

export type CvKind = "PDF" | "DOCX";

/** What the app knows about a CV once it is in */
export type CvFile = { name: string; kind: CvKind; pages: number; bytes: number };

export const MAX_BYTES = 5 * 1024 * 1024;

/** What the file dialog offers */
export const ACCEPT = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type CvProblem = { title: string; hint: string };

function kindOf(file: File): CvKind | null {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "PDF";
  if (file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || name.endsWith(".docx")) return "DOCX";
  return null;
}

/** Why a file cannot be a CV here, or null when it can */
export function problemWith(file: File): CvProblem | null {
  if (!kindOf(file)) return { title: "To nie jest PDF ani DOCX", hint: "zapisz CV w jednym z nich" };
  if (file.size > MAX_BYTES) return { title: "Ten plik ma ponad 5 MB", hint: "zmniejsz go albo zapisz na nowo" };
  return null;
}

// The board's pace, kept as the fastest the sheet moves: 4% every 40 ms (about a second), then a moment of reading.
// A small file is sent at once; shown at that speed, the states would only flash by
const TICK_MS = 40;
const TICK_PCT = 4;
const READ_MS = 420;
// A "no" from the server is not shown sooner than this after the file was dropped
const REFUSE_MS = 700;

/** Why the server would not take the file, in the sheet's two lines */
export function problemFrom(e: unknown): CvProblem {
  if (!(e instanceof ApiError) || !e.status) return { title: "Nie udało się wysłać pliku", hint: "sprawdź połączenie i spróbuj jeszcze raz" };
  if (e.status === 413) return { title: "Ten plik ma ponad 5 MB", hint: "zmniejsz go albo zapisz na nowo" };
  if (/prawie nie ma tekstu/.test(e.detail)) return { title: "W tym pliku nie ma tekstu", hint: "to skan? zapisz CV jako PDF z tekstem" };
  if (/PDF i DOCX/.test(e.detail)) return { title: "To nie jest PDF ani DOCX", hint: "zapisz CV w jednym z nich" };
  if (e.status === 422) return { title: "Nie możemy odczytać tego pliku", hint: "zapisz CV jeszcze raz jako PDF albo DOCX" };
  return { title: "Coś poszło nie tak", hint: "spróbuj jeszcze raz za chwilę" };
}

/**
 * Sends the CV and waits for its reading. Progress is in percent (100 = sent, the server is reading); it follows what has
 * really left the browser, but no faster than the board's pace. Abort through the signal. `newer`: the CV is a newer one
 * that waits beside the one on file until the person takes it (the tab "CV"); the answer then says what it changes.
 */
export function sendCv<T extends { cv: CvView }>(file: File, onProgress: (pct: number) => void, signal: AbortSignal, newer = false): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const began = Date.now();
    let sent = 0;
    let shown = 0;
    let readSince = 0;
    let answer: T | null = null;
    let refused: unknown = null;
    const tick = window.setInterval(() => {
      if (refused) {
        if (Date.now() - began < REFUSE_MS) return;
        window.clearInterval(tick);
        reject(refused);
        return;
      }
      const next = Math.min(sent, shown + TICK_PCT);
      if (next !== shown) {
        shown = next;
        onProgress(shown);
      }
      if (shown < 100) return;
      if (!readSince) readSince = Date.now();
      if (answer && Date.now() - readSince >= READ_MS) {
        window.clearInterval(tick);
        resolve(answer);
      }
    }, TICK_MS);
    sendFile<T>(`/cv?pending=${newer}`, file, (pct) => (sent = pct), signal).then(
      (got) => {
        sent = 100;
        answer = got;
      },
      (e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") {
          window.clearInterval(tick);
          reject(e);
        } else refused = e;
      },
    );
  });
}

export function uploadCv(file: File, onProgress: (pct: number) => void, signal: AbortSignal): Promise<CvView> {
  return sendCv<{ cv: CvView }>(file, onProgress, signal).then((got) => got.cv);
}

/**
 * The CV is in: it is the one on file from now on. What an earlier CV started (the picked technologies, the requirements
 * being walked through) starts again with it; a search already saved stays as it is.
 */
export function keepCv(cv: CvView): void {
  take({ cv });
  update({ picks: null, checks: {}, draft: null, seed: null, sel: 0, done: {} });
}

/** 188416 → "184 KB", 2411724 → "2,3 MB" */
export function sizeText(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}
