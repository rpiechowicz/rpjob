/**
 * An advert's description, laid out to be read: headings, paragraphs and lists, found in the plain text by fixed rules
 * (no guessing by a model). A short line that ends with ":" or names a usual part of an advert is a heading; lines with a
 * bullet are list items, and so are two or more short lines in a row.
 */

export type Block = { k: "h"; t: string } | { k: "p"; t: string } | { k: "ul"; items: { t: string; pic: boolean }[] };

const HEADS =
  /^(about( us| the (role|project|company|team|job|position))?|o (nas|firmie|projekcie|roli|stanowisku)|location|lokalizacja|miejsce pracy|what we offer|we offer|our offer|oferujemy|co oferujemy|benefits?|benefity|requirements?|wymagania|must have|nice to have|mile widziane|responsibilities|obowiązki|zakres obowiązków|your (role|tasks|responsibilities|profile)|twoje zadania|twój zakres obowiązków|tasks|zadania|tech ?stack|technolog(ies|ie)|stack|project|projekt|who we are|kim jesteśmy|who are we looking for|kogo szukamy|we are looking for|szukamy|what you will do|what you'll do|czym się zajmiesz|what we expect|czego oczekujemy|our requirements|recruitment process|proces rekrutacji|how we work|jak pracujemy|team|zespół|company|firma|position|stanowisko|job description|opis stanowiska|qualifications|kwalifikacje|skills|umiejętności|salary|wynagrodzenie|conditions|warunki)\b/i;
const BULLET = /^[-•*–·▪●◦✓✔➤►>]\s*/;
const PIC = /^\p{Extended_Pictographic}/u;

export function blocksOf(text: string): Block[] {
  const lines = text
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  const words = (t: string) => t.split(/\s+/).length;
  const marked = (t: string) => BULLET.test(t) || PIC.test(t);
  const isHead = (t: string, i: number) => {
    if (marked(t)) return false;
    if (/:$/.test(t) && t.length <= 80) return true;
    if (t.length > 44 || words(t) > 5 || /[.,;!?)]$/.test(t) || !/^[\p{Lu}0-9]/u.test(t)) return false;
    const next = lines[i + 1];
    const prev = lines[i - 1];
    if (!next) return false;
    return HEADS.test(t) || (next.length >= 2 * t.length && (!prev || prev.length >= 110 || /:$/.test(prev)));
  };
  const itemLike = (t: string) => marked(t) || (t.length <= 140 && !/[.!?]$/.test(t));
  const out: Block[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length >= 2 || (list.length === 1 && marked(list[0]))) out.push({ k: "ul", items: list.map((t) => ({ t: t.replace(BULLET, ""), pic: PIC.test(t) })) });
    else list.forEach((t) => out.push({ k: "p", t }));
    list = [];
  };
  lines.forEach((t, i) => {
    if (isHead(t, i)) {
      flush();
      out.push({ k: "h", t: t.replace(/:$/, "") });
    } else if (itemLike(t)) list.push(t);
    else {
      flush();
      out.push({ k: "p", t });
    }
  });
  flush();
  return out;
}

/** About how long the text takes to read, in minutes */
export function readMinutes(text: string): number {
  return Math.max(1, Math.round(text.split(/\s+/).length / 200));
}
