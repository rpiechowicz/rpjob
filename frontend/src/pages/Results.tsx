import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { api, type OfferCard, type SavedSearch } from "@/api";
import * as I from "@/components/Icons";
import { num, payText, plural, roleLabel, thousands, whereText } from "@/format";

const TABS = [
  ["all", "Wszystkie"],
  ["new", "Nowe"],
  ["saved", "Zapisane"],
  ["sent", "Wysłane"],
] as const;
type Tab = (typeof TABS)[number][0];
const PAGE = 50;

function criteriaLine(s: SavedSearch): string {
  return [
    s.techs.length ? s.techs.join(s.techs_all ? " i " : " lub ") : "każda technologia",
    s.roles.map(roleLabel).join(", "),
    s.levels.join(", "),
    whereText(s.remote, s.onsite, s.cities),
    payText(s.min_pay),
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * A search's results: its criteria with the way back to change them, the tabs, a filter by word,
 * the sort, and the offers as rows. The full row and the offer's panel from the canvas come next;
 * for now a row opens the original advert.
 */
export function ResultsPage() {
  const [params] = useSearchParams();
  const searchId = Number(params.get("search")) || null;
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("match");
  const [limit, setLimit] = useState(PAGE);
  const qc = useQueryClient();

  const search = useQuery({ queryKey: ["search", searchId], queryFn: () => api.search(searchId!), enabled: !!searchId });
  const qs = new URLSearchParams({ tab, sort, limit: String(limit) });
  if (searchId) qs.set("search", String(searchId));
  if (q.trim()) qs.set("q", q.trim());
  const offers = useQuery({ queryKey: ["offers", qs.toString()], queryFn: () => api.offers(qs), placeholderData: keepPreviousData });
  const status = useMutation({
    mutationFn: ({ id, st }: { id: number; st: string }) => api.setStatus(id, st),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["offers"] }),
  });

  // Leaving the results: what was new is seen now (the badge on the saved search resets)
  useEffect(() => {
    if (!searchId) return;
    return () => {
      api.viewed(searchId).then(() => qc.invalidateQueries({ queryKey: ["searches"] }));
    };
  }, [searchId, qc]);
  useEffect(() => setLimit(PAGE), [tab, q, sort, searchId]);

  const data = offers.data;
  const s = search.data;
  return (
    <div className="wrap results">
      <div className="res-head">
        <Link to={searchId ? `/?search=${searchId}` : "/"} className="back" aria-label="Wróć do wyszukiwania">
          <I.Back size={16} stroke={2.2} />
        </Link>
        <h1>{s?.name ?? (searchId ? "…" : "Wszystkie oferty IT")}</h1>
        <span className="crit">{s ? criteriaLine(s) : searchId ? "" : "bez kryteriów: ustaw je na stronie Szukaj"}</span>
        <Link to={searchId ? `/?search=${searchId}` : "/"} className="edit">
          <I.Pen size={15} />
          Zmień kryteria
        </Link>
      </div>

      <div className="tabs" role="tablist" aria-label="Filtr ofert">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "on" : ""} onClick={() => setTab(key)}>
            <span>{label}</span>
            <span className="n">{data ? num(data.counts[key]) : "·"}</span>
          </button>
        ))}
      </div>

      <div className="toolbar">
        <label className="q">
          <I.Search size={16} />
          <span className="sr">Szukaj w wynikach</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="W wynikach: firma, stanowisko, technologia" />
          {q && (
            <button type="button" className="x" aria-label="Wyczyść" onClick={() => setQ("")} style={{ color: "var(--text-2)" }}>
              <I.X size={14} stroke={2.2} />
            </button>
          )}
        </label>
        <label>
          <span className="sr">Sortuj</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="match">Najlepiej dopasowane</option>
            <option value="new">Najnowsze</option>
            <option value="pay">Najwyższa stawka</option>
            <option value="exp">Wkrótce wygasają</option>
          </select>
        </label>
      </div>

      {offers.error && <div className="err">Nie mogę wczytać ofert: {(offers.error as Error).message}</div>}
      {!data && !offers.error && <span className="skel" style={{ width: "100%", height: 420 }} />}
      {data && (
        <>
          <div className="list">
            {data.items.map((o, i) => (
              <Row key={o.id} o={o} delay={Math.min(i, 12) * 25} onStatus={(st) => status.mutate({ id: o.id, st })} />
            ))}
            {!data.items.length && <div className="blank">Tu nic nie ma. {tab === "all" ? "Zmień kryteria albo słowo w wynikach." : "Inna zakładka?"}</div>}
          </div>
          {data.total > data.items.length && (
            <button type="button" className="more" onClick={() => setLimit((l) => l + PAGE)}>
              Pokaż kolejne ({num(data.total - data.items.length)})
            </button>
          )}
        </>
      )}
    </div>
  );
}

function payLine(o: OfferCard): { main: string; sub: string } {
  const p = o.pay;
  const lo = p.b2b_min ?? p.uop_min;
  const hi = p.b2b_max ?? p.uop_max;
  if (!lo && !hi) return { main: "stawka nie podana", sub: "" };
  const k = (v: number) => (Math.round(v / 100) / 10).toString().replace(".", ",");
  const main = lo && hi && lo !== hi ? `${k(lo)}–${k(hi)} tys.` : thousands((hi ?? lo)!);
  const kind = p.b2b_max || p.b2b_min ? (p.uop_max || p.uop_min ? "B2B lub UoP" : "B2B netto") : "UoP brutto";
  const hour = p.hourly?.max ? ` · ${p.hourly.given ? "" : "≈"}${p.hourly.max} zł/h` : "";
  return { main, sub: kind + hour };
}

function modeLine(o: OfferCard): string {
  if (o.mode === "remote") return "Zdalnie";
  const where = o.cities.slice(0, 2).join(", ") + (o.cities.length > 2 ? ` +${o.cities.length - 2}` : "");
  return `${o.mode === "hybrid" ? "Hybryda" : "Biuro"}${where ? ` · ${where}` : ""}`;
}

function Row({ o, delay, onStatus }: { o: OfferCard; delay: number; onStatus: (st: string) => void }) {
  const pay = payLine(o);
  const saved = o.status === "saved";
  const tier = o.score >= 9 ? " hi" : o.score >= 8 ? " mid" : "";
  return (
    <div className="orow" style={{ animationDelay: `${delay}ms` }}>
      <span className="logo">{o.company.logo ? <img src={o.company.logo} alt="" loading="lazy" /> : o.company.name.slice(0, 1)}</span>
      <div className="ob">
        <div className="t">
          <a href={o.url ?? "#"} target="_blank" rel="noreferrer" onClick={() => onStatus("seen")}>
            {o.title}
          </a>
          {o.fresh && <span className="fresh">Nowa</span>}
        </div>
        <span className="m">
          <b>{o.company.name}</b> · {modeLine(o)}
          {o.seniority.length ? ` · ${o.seniority.join(", ")}` : ""}
          {o.days_left != null && o.days_left <= 3 ? ` · wygasa ${o.days_left === 0 ? "dziś" : `za ${o.days_left} ${plural(o.days_left, ["dzień", "dni", "dni"])}`}` : ""}
        </span>
        {o.must.length > 0 && (
          <div className="sk">
            {o.must.slice(0, 8).map((s) => (
              <span key={s.name} className={s.focus ? "focus" : s.have ? "have" : "miss"}>
                {s.name}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="opay">
        <b>{pay.main}</b>
        <span>{pay.sub}</span>
      </div>
      <span className={`score${tier}`} title="Dopasowanie do profilu, 0–10">
        {o.score.toFixed(1).replace(".", ",")}
      </span>
      <div className="oact">
        <button type="button" className={`icon-btn${saved ? " saved-on" : ""}`} aria-pressed={saved} aria-label={saved ? "Odznacz zapisaną" : "Zapisz"} onClick={() => onStatus(saved ? "seen" : "saved")}>
          <I.Bookmark size={16} />
        </button>
        {o.url && (
          <a className="icon-btn" href={o.url} target="_blank" rel="noreferrer" aria-label="Otwórz ogłoszenie" onClick={() => onStatus("seen")}>
            <I.External size={16} />
          </a>
        )}
      </div>
    </div>
  );
}
