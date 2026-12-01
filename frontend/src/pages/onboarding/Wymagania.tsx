import "./onboarding.css";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { api, type Draft, draftOf, type Preview, sameDraft, type Step } from "@/api";
import DotGrid from "@/components/bits/DotGrid";
import * as I from "@/components/Icons";
import { num, payText, plural, roleLabel, whereText, zl } from "@/format";

import { Arrow, FlowSteps, OnboardingHeader, Tick } from "./parts";

const LEVELS = ["Junior", "Mid", "Senior", "Lead"];
const CONTRACTS = [
  ["b2b", "B2B"],
  ["uop", "Umowa o pracę"],
] as const;
const PICKS = [15000, 20000, 25000, 30000];
const CITIES_SHOWN = 8;
const TECHS_SHOWN = 12;

type Set = (patch: Partial<Draft>) => void;

const offersWord = (n: number) => plural(n, ["oferta", "oferty", "ofert"]);
const toggle = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Step 3, "Wymagania": the search the CV started, to set as wanted. Each criterion a card, every option
 * with how many offers it leaves; at the side, staying in view, what the search finds, what each step
 * cuts, what to loosen and the best matches. Changes are kept as they are made.
 */
export function WymaganiaPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const wanted = Number(params.get("search")) || null;
  const list = useQuery({ queryKey: ["searches"], queryFn: api.searches, enabled: !wanted });
  const id = wanted ?? list.data?.items[0]?.id ?? null;
  const search = useQuery({ queryKey: ["search", id], queryFn: () => api.search(id!), enabled: !!id });
  const [draft, setDraft] = useState<Draft | null>(null);
  const savedRef = useRef<Draft | null>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    if (list.isSuccess && !list.data.items.length && !wanted) navigate("/start", { replace: true });
  }, [list.isSuccess, list.data, wanted, navigate]);
  useEffect(() => {
    if (search.data && !draft) {
      const d = draftOf(search.data);
      savedRef.current = d;
      setDraft(d);
    }
  }, [search.data, draft]);

  const asked = useDebounced(draft, 140);
  const preview = useQuery({ queryKey: ["preview", asked], queryFn: () => api.preview(asked!), placeholderData: keepPreviousData, enabled: !!asked });

  // Kept as it is made: the search is the user's own, the side's best matches read it
  const kept = useDebounced(draft, 650);
  const [version, setVersion] = useState(0);
  const save = useMutation({
    mutationFn: (d: Draft) => api.updateSearch(id!, d),
    onSuccess: (_s, d) => {
      savedRef.current = d;
      setVersion((v) => v + 1);
      qc.invalidateQueries({ queryKey: ["searches"] });
    },
  });
  useEffect(() => {
    if (kept && id && savedRef.current && !sameDraft(kept, savedRef.current)) save.mutate(kept);
  }, [kept, id]);
  const best = useQuery({
    queryKey: ["wy-best", id, version],
    queryFn: () => api.offers(new URLSearchParams({ search: String(id), limit: "3", sort: "match" })),
    enabled: !!id && version >= 0,
    placeholderData: keepPreviousData,
  });

  const show = useMutation({
    mutationFn: async () => {
      if (draft && savedRef.current && !sameDraft(draft, savedRef.current)) await api.updateSearch(id!, draft);
    },
    onSuccess: () => navigate(`/oferty?search=${id}`),
  });

  const set: Set = (patch) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const p = preview.data;

  return (
    <div className="ob-page">
      <div className="ob-glow" aria-hidden="true" />
      <div className="ob-dots faint" aria-hidden="true">
        <DotGrid dotSize={2} gap={26} baseColor="#252A34" activeColor="#4460F0" proximity={110} />
      </div>
      <OnboardingHeader />

      <main className="ob-main an-main">
        <section className="ob-card wide" aria-labelledby="h-wy">
          <div className="ob-steps-wrap">
            <FlowSteps current={3} />
          </div>

          <div className="an-title">
            <div>
              <h2 id="h-wy" className="ob-h2">
                Czego szukasz
              </h2>
              <p className="ob-sub">
                Zaczęliśmy od Twojego CV. {p ? `Przeszukujemy ${num(p.base)} ${plural(p.base, ["ofertę", "oferty", "ofert"])} IT; ` : ""}przy każdej opcji widać od
                razu, ile zostaje.
              </p>
            </div>
            {save.isPending ? (
              <span className="wy-saved">Zapisuję…</span>
            ) : version > 0 ? (
              <span className="wy-saved ok">
                <Tick size={12} stroke={3.2} /> Zapisane
              </span>
            ) : null}
          </div>

          <div className="an-grid">
            {draft ? (
              <div className="wy-form">
                <TechCard draft={draft} p={p} set={set} />
                <RoleCard draft={draft} p={p} set={set} />
                <LevelCard draft={draft} p={p} set={set} />
                <WhereCard draft={draft} p={p} set={set} />
                <PayCard draft={draft} p={p} set={set} />
                <ContractCard draft={draft} p={p} set={set} />
              </div>
            ) : (
              <div className="wy-form" aria-busy="true">
                {[180, 120, 110, 220, 240, 110].map((h, i) => (
                  <span key={i} className="an-sk" style={{ height: h }} />
                ))}
              </div>
            )}
            <aside className="wy-side" aria-label="Co znajdzie to wyszukiwanie">
              <Side draft={draft} p={p} error={preview.error as Error | null} set={set} best={best.data?.items ?? []} bestLoading={best.isLoading} />
            </aside>
          </div>

          {show.error && (
            <div className="ob-err" role="alert" style={{ margin: "0 30px 16px" }}>
              Nie udało się zapisać: {(show.error as Error).message}
            </div>
          )}
          <div className="ob-foot wy-foot">
            <Link to="/analiza" className="ob-ghost">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m15 18-6-6 6-6" />
              </svg>
              Wróć do analizy
            </Link>
            <button type="button" className="ob-next" disabled={!p?.total || show.isPending} onClick={() => show.mutate()}>
              {p?.total ? `Pokaż ${num(p.total)} ${plural(p.total, ["ofertę", "oferty", "ofert"])}` : "Nic nie pasuje"}
              <Arrow />
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}

type CardProps = { draft: Draft; p?: Preview; set: Set };

/** A criterion: its icon, its name, and "dowolne" or a way to clear it */
function Card(props: { icon: ReactNode; color: string; title: string; picked: boolean; any: string; onClear: () => void; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="an-card wy-card" aria-label={props.title}>
      <header className="wy-card-h">
        <span className="wy-ico" style={{ ["--fc" as string]: props.color }}>
          {props.icon}
        </span>
        <b>{props.title}</b>
        {props.aside}
        {props.picked ? (
          <button type="button" className="wy-clear" onClick={props.onClear}>
            Wyczyść
          </button>
        ) : (
          <span className="wy-any">{props.any}</span>
        )}
      </header>
      {props.children}
    </section>
  );
}

function Chip({ on, count, children, onClick, disabled }: { on: boolean; count?: number; children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={`fc-chip${on ? " on" : ""}${!on && count === 0 ? " zero" : ""}`} aria-pressed={on} aria-disabled={disabled} onClick={() => !disabled && onClick()}>
      <span className="fc-mark" aria-hidden="true">
        {on ? (
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        )}
      </span>
      {children}
      {count !== undefined && <em>{num(count)}</em>}
    </button>
  );
}

function TechCard({ draft, p, set }: CardProps) {
  const [more, setMore] = useState(false);
  const counts = useMemo(() => new Map((p?.facets.techs ?? []).map((t) => [t.name.toLowerCase(), t.count])), [p]);
  const popular = (p?.facets.techs ?? []).filter((t) => !draft.techs.some((x) => x.toLowerCase() === t.name.toLowerCase()));
  const shown = more ? popular : popular.slice(0, TECHS_SHOWN);
  return (
    <Card
      icon={<I.Code size={16} />}
      color="#7C93FF"
      title="Technologie"
      picked={draft.techs.length > 0}
      any="dowolne"
      onClear={() => set({ techs: [], techs_all: false })}
      aside={
        draft.techs.length > 1 ? (
          <div className="wy-seg" role="group" aria-label="Jak łączyć technologie">
            <button type="button" aria-pressed={!draft.techs_all} onClick={() => set({ techs_all: false })}>
              którakolwiek
            </button>
            <button type="button" aria-pressed={draft.techs_all} onClick={() => set({ techs_all: true })}>
              wszystkie
            </button>
          </div>
        ) : null
      }
    >
      <div className="fc-chips">
        {draft.techs.map((t) => (
          <Chip key={t} on count={counts.get(t.toLowerCase())} onClick={() => set({ techs: toggle(draft.techs, t) })}>
            {t}
          </Chip>
        ))}
      </div>
      {shown.length > 0 && (
        <>
          <span className="wy-sub">Najczęstsze w ofertach</span>
          <div className="fc-chips">
            {shown.map((t) => (
              <Chip key={t.name} on={false} count={t.count} onClick={() => set({ techs: [...draft.techs, t.name] })}>
                {t.name}
              </Chip>
            ))}
            {popular.length > TECHS_SHOWN && (
              <button type="button" className="fc-more" aria-expanded={more} onClick={() => setMore((v) => !v)}>
                {more ? "Mniej" : `+${popular.length - TECHS_SHOWN} więcej`}
              </button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

function RoleCard({ draft, p, set }: CardProps) {
  const [more, setMore] = useState(false);
  const roles = [...(p?.facets.roles ?? [])].sort((a, b) => Number(draft.roles.includes(b.name)) - Number(draft.roles.includes(a.name)) || b.count - a.count);
  // The roles with offers (and the chosen), the empty ones behind "+N innych"
  const shown = more ? roles : roles.filter((r) => r.count > 0 || draft.roles.includes(r.name));
  const hidden = roles.length - shown.length;
  return (
    <Card icon={<I.Briefcase size={16} />} color="#E86FA5" title="Stanowisko" picked={draft.roles.length > 0} any="każde" onClear={() => set({ roles: [] })}>
      <div className="fc-chips">
        {shown.map((r) => (
          <Chip key={r.name} on={draft.roles.includes(r.name)} count={r.count} onClick={() => set({ roles: toggle(draft.roles, r.name) })}>
            {roleLabel(r.name)}
          </Chip>
        ))}
        {(hidden > 0 || more) && (
          <button type="button" className="fc-more" aria-expanded={more} onClick={() => setMore((v) => !v)}>
            {more ? "Mniej" : `+${hidden} ${plural(hidden, ["inne", "inne", "innych"])}`}
          </button>
        )}
        {!roles.length && <span className="an-sk" style={{ width: "100%", height: 34 }} />}
      </div>
    </Card>
  );
}

function LevelCard({ draft, p, set }: CardProps) {
  const counts = new Map((p?.facets.levels ?? []).map((l) => [l.name, l.count]));
  return (
    <Card icon={<I.Chart size={16} />} color="#B49BFF" title="Poziom" picked={draft.levels.length > 0} any="każdy" onClear={() => set({ levels: [] })}>
      <div className="wy-levels" role="group" aria-label="Poziom">
        {LEVELS.map((lv) => {
          const on = draft.levels.includes(lv);
          return (
            <button key={lv} type="button" aria-pressed={on} className={on ? "on" : ""} onClick={() => set({ levels: toggle(draft.levels, lv) })}>
              <b>{lv}</b>
              <span>
                {num(counts.get(lv) ?? 0)} {offersWord(counts.get(lv) ?? 0)}
              </span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

function WhereCard({ draft, p, set }: CardProps) {
  const [more, setMore] = useState(false);
  const all = p?.facets.cities ?? [];
  const shown = more ? all : all.filter((c, i) => i < CITIES_SHOWN || draft.cities.includes(c.name));
  const hidden = all.length - shown.length;
  const picked = !draft.remote || !draft.onsite || draft.cities.length > 0;
  return (
    <Card icon={<I.Pin size={16} />} color="#F0A35E" title="Gdzie" picked={picked} any="wszędzie" onClear={() => set({ remote: true, onsite: true, cities: [] })}>
      <div className="wy-modes">
        <button type="button" role="switch" aria-checked={draft.remote} className="wy-mode" onClick={() => set({ remote: !draft.remote })}>
          <span className="wy-mode-t">
            <b>Zdalnie</b>
            <span>Cały tydzień z domu</span>
          </span>
          <em>{num(p?.facets.remote ?? 0)}</em>
          <span className="ck-switch" aria-hidden="true">
            <i />
          </span>
        </button>
        <button type="button" role="switch" aria-checked={draft.onsite} className="wy-mode" onClick={() => set({ onsite: !draft.onsite })}>
          <span className="wy-mode-t">
            <b>Hybrydowo lub w biurze</b>
            <span>{draft.cities.length ? draft.cities.join(", ") : "W każdym mieście"}</span>
          </span>
          <em>{num(p?.facets.onsite ?? 0)}</em>
          <span className="ck-switch" aria-hidden="true">
            <i />
          </span>
        </button>
      </div>
      {draft.onsite && (
        <>
          <span className="wy-sub">Miasta dla hybrydy i biura</span>
          <div className="fc-chips">
            {shown.map((c) => (
              <Chip key={c.name} on={draft.cities.includes(c.name)} count={c.count} onClick={() => set({ cities: toggle(draft.cities, c.name) })}>
                {c.name}
              </Chip>
            ))}
            {(hidden > 0 || more) && (
              <button type="button" className="fc-more" aria-expanded={more} onClick={() => setMore((m) => !m)}>
                {more ? "Mniej" : `+${hidden} więcej`}
              </button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

function PayCard({ draft, p, set }: CardProps) {
  const bins = p?.facets.pay_bins ?? [];
  const max = Math.max(1, ...bins.map((b) => b.count));
  return (
    <Card icon={<I.Wallet size={16} />} color="#3FB27F" title="Stawka" picked={draft.min_pay > 0 || draft.no_pay} any="bez limitu" onClear={() => set({ min_pay: 0, no_pay: false })}>
      <div className="wy-pay">
        <button type="button" className="wy-step" aria-label="Mniej o tysiąc" disabled={!draft.min_pay} onClick={() => set({ min_pay: Math.max(0, draft.min_pay - 1000) })}>
          −
        </button>
        <div className="wy-pay-now" aria-live="polite">
          <b>{draft.min_pay ? `od ${zl(draft.min_pay)}` : "Bez limitu"}</b>
          <span>{draft.min_pay ? `górne widełki miesięcznie, około ${Math.round(draft.min_pay / 168)} zł/h na B2B` : "górne widełki, miesięcznie"}</span>
        </div>
        <button type="button" className="wy-step" aria-label="Więcej o tysiąc" onClick={() => set({ min_pay: Math.min(100000, draft.min_pay + 1000) })}>
          +
        </button>
      </div>
      <div className="wy-hist" role="group" aria-label="Rozkład stawek: kliknij słupek, by ustawić próg">
        {bins.map((b, i) => {
          const lit = !draft.min_pay || b.from >= draft.min_pay || (i === bins.length - 1 && draft.min_pay >= b.from);
          const next = bins[i + 1]?.from;
          const range = i === 0 ? "do 10 tys." : next ? `${b.from / 1000}–${next / 1000} tys.` : `od ${b.from / 1000} tys.`;
          return (
            <button
              key={b.from}
              type="button"
              className={lit ? "lit" : ""}
              style={{ height: `${Math.max(4, Math.round((b.count / max) * 100))}%` }}
              aria-label={`${range}: ${b.count} ${offersWord(b.count)}, ustaw próg`}
              title={`${range}: ${num(b.count)} ${offersWord(b.count)}`}
              onClick={() => set({ min_pay: b.from })}
            />
          );
        })}
        {!bins.length && <span className="an-sk" style={{ width: "100%", height: "100%" }} />}
      </div>
      <div className="wy-axis" aria-hidden="true">
        <span>do 10</span>
        <span>20</span>
        <span>30</span>
        <span>40</span>
        <span>50+ tys.</span>
      </div>
      <div className="wy-pay-foot">
        <div className="fc-chips">
          {PICKS.map((v) => (
            <Chip key={v} on={draft.min_pay === v} onClick={() => set({ min_pay: draft.min_pay === v ? 0 : v })}>
              {v / 1000} tys.
            </Chip>
          ))}
        </div>
        <button type="button" role="switch" aria-checked={draft.no_pay} className="ck-toggle" onClick={() => set({ no_pay: !draft.no_pay })}>
          <span>
            Także bez stawki <em className="wy-n">{num(p?.facets.no_pay ?? 0)}</em>
          </span>
          <span className="ck-switch" aria-hidden="true">
            <i />
          </span>
        </button>
      </div>
    </Card>
  );
}

function ContractCard({ draft, p, set }: CardProps) {
  return (
    <Card icon={<I.File size={16} />} color="#4FC7B4" title="Umowa" picked={draft.contracts.length > 0} any="dowolna" onClear={() => set({ contracts: [] })}>
      <div className="fc-chips">
        {CONTRACTS.map(([k, label]) => (
          <Chip key={k} on={draft.contracts.includes(k)} count={p?.facets.contracts[k]} onClick={() => set({ contracts: toggle(draft.contracts, k) })}>
            {label}
          </Chip>
        ))}
      </div>
    </Card>
  );
}

const STEP_NAME: Record<Step, string> = {
  all: "Wszystkie",
  tech: "Technologie",
  role: "Stanowisko",
  level: "Poziom",
  where: "Gdzie",
  pay: "Stawka",
  contract: "Umowa",
};

function stepValue(step: Step, d: Draft): string {
  switch (step) {
    case "all":
      return "oferty IT";
    case "tech":
      return d.techs.length ? d.techs.join(d.techs_all ? " i " : " lub ") : "dowolne";
    case "role":
      return d.roles.map(roleLabel).join(", ") || "każde";
    case "level":
      return d.levels.join(", ") || "każdy";
    case "where":
      return whereText(d.remote, d.onsite, d.cities);
    case "pay":
      return payText(d.min_pay);
    case "contract":
      return d.contracts.length === 2 ? "B2B lub UoP" : d.contracts[0] === "b2b" ? "B2B" : d.contracts[0] === "uop" ? "umowa o pracę" : "dowolna";
  }
}

function payOf(o: { pay: { b2b_min: number | null; b2b_max: number | null; uop_min: number | null; uop_max: number | null } }): string {
  const lo = o.pay.b2b_min ?? o.pay.uop_min;
  const hi = o.pay.b2b_max ?? o.pay.uop_max;
  if (!lo && !hi) return "bez stawki";
  return `${lo ? Math.round(lo / 1000) : "?"}–${hi ? Math.round(hi / 1000) : "?"} tys.`;
}

/** The side: what the search finds, the facts, what to loosen, what each step cuts, the best matches */
function Side(props: { draft: Draft | null; p?: Preview; error: Error | null; set: Set; best: import("@/api").OfferCard[]; bestLoading: boolean }) {
  const { draft, p, set } = props;
  if (props.error && !p) return <div className="an-card wy-panel ob-err">Nie mogę policzyć ofert: {props.error.message}</div>;
  if (!p || !draft) {
    return (
      <div className="an-card wy-panel" aria-busy="true">
        <span className="an-sk" style={{ width: "60%", height: 60 }} />
        <span className="an-sk" style={{ height: 70 }} />
        <span className="an-sk" style={{ height: 260 }} />
      </div>
    );
  }
  const steps = p.funnel.slice(1);
  // Scaled to what the technologies leave: the steps after it show what each one cuts
  const scale = Math.max(1, steps[0]?.count ?? 1);
  let worst = -1;
  let worstCut = 0;
  p.funnel.forEach((f, i) => {
    if (i < 2) return;
    const cut = p.funnel[i - 1].count - f.count;
    if (cut > worstCut) {
      worstCut = cut;
      worst = i;
    }
  });
  const pool = p.base - p.excluded;
  return (
    <div className="an-card wy-panel">
      <div className="wy-count" aria-live="polite">
        <b key={p.total} className={p.total ? "" : "zero"}>
          {num(p.total)}
        </b>
        <span>{plural(p.total, ["oferta pasuje", "oferty pasują", "ofert pasuje"])}</span>
      </div>
      <p className="wy-count-sub">
        z {num(pool)} ofert IT
        {p.new > 0 && (
          <>
            {" · "}
            <em>
              {p.new} {plural(p.new, ["nowa", "nowe", "nowych"])}
            </em>{" "}
            z ostatniej doby
          </>
        )}
      </p>
      <dl className="wy-facts">
        <div>
          <dd>{num(p.companies)}</dd>
          <dt>{plural(p.companies, ["firma", "firmy", "firm"])}</dt>
        </div>
        <div>
          <dd>{p.remote_share == null ? "–" : `${Math.round(p.remote_share * 100)}%`}</dd>
          <dt>zdalnie</dt>
        </div>
        <div>
          <dd>{p.median_top ? `${Math.round(p.median_top / 1000)} tys.` : "–"}</dd>
          <dt title="Mediana górnych widełek: połowa ofert płaci więcej, połowa mniej">mediana stawek</dt>
        </div>
      </dl>

      {p.hint && (
        <div className="wy-hint">
          <I.Bulb size={18} />
          <span>
            <b>{p.hint.label}</b>
            <small>
              {num(p.hint.count)} {offersWord(p.hint.count)}, o {num(p.hint.count - p.total)} więcej
            </small>
          </span>
          <button type="button" onClick={() => p.hint && set(p.hint.patch)}>
            Zmień
          </button>
        </div>
      )}

      <div className="wy-funnel">
        <span className="wy-h">Co ile odcina</span>
        {steps.map((f, j) => {
          const i = j + 1;
          const cut = p.funnel[i - 1].count - f.count;
          const width = f.count ? Math.max(2, Math.round((f.count / scale) * 1000) / 10) : 0;
          return (
            <div key={f.key} className={`wy-fs${i === worst ? " hot" : ""}`}>
              <div className="wy-fs-line">
                <span className="n">{STEP_NAME[f.key]}</span>
                <span className="v" title={stepValue(f.key, draft)}>
                  {stepValue(f.key, draft)}
                </span>
                <span className="c">{cut ? `−${num(cut)}` : ""}</span>
                <b>{num(f.count)}</b>
              </div>
              <span className="wy-track">
                <span style={{ width: `${width}%` }} />
              </span>
            </div>
          );
        })}
      </div>

      <div className="wy-best">
        <span className="wy-h">Najlepiej pasujące</span>
        {props.best.length ? (
          <ul>
            {props.best.map((o) => (
              <li key={o.id}>
                <span className="wy-logo" aria-hidden="true">
                  {o.company.logo ? <img src={o.company.logo} alt="" /> : o.company.name.slice(0, 1)}
                </span>
                <span className="wy-best-t">
                  <b title={o.title}>{o.title}</b>
                  <small>
                    {o.company.name} · {o.mode === "remote" ? "zdalnie" : o.cities.slice(0, 2).join(", ") || "biuro"}
                  </small>
                </span>
                <span className="wy-best-r">
                  <em className={`wy-score${o.score >= 8 ? " hi" : o.score >= 6 ? " mid" : ""}`}>{o.score}</em>
                  <small>{payOf(o)}</small>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="wy-none">{props.bestLoading ? "Szukam…" : "Tu pojawią się najlepsze oferty."}</p>
        )}
      </div>

      <button type="button" role="switch" aria-checked={draft.notify} className="ck-toggle wy-notify" onClick={() => set({ notify: !draft.notify })}>
        <span>
          <b>Daj znać o nowych</b>
          <small>mail po pobraniach o 7:00 i 15:00</small>
        </span>
        <span className="ck-switch" aria-hidden="true">
          <i />
        </span>
      </button>
    </div>
  );
}
