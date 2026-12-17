import { Link } from "react-router";

import type { Gaps as GapList } from "@/server";
import { cap, plural } from "@/ui/format";
import { PATHS } from "@/ui/Shell";

import { type Check, type Diff as Changes, MAX_FOCUS, type Profile as Facts, SHOWN, type Skill } from "./data";

const H2: React.CSSProperties = { margin: 0, fontSize: 17, lineHeight: 1.3, fontWeight: 600, letterSpacing: "-0.01em", color: "#EFECE5" };
const HEAD: React.CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "2px 16px" };
const SIDE: React.CSSProperties = { fontSize: 13, color: "#8C877D" };
const DT: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#B5B0A6" };
const DD: React.CSSProperties = { margin: 0, fontSize: 15, lineHeight: 1.35, fontWeight: 600, letterSpacing: "-0.01em", color: "#EFECE5" };
const SRC: React.CSSProperties = { margin: 0, minWidth: 0, fontSize: 13, lineHeight: 1.45, color: "#8C877D" };
const section = (delay?: number, top = 28): React.CSSProperties => ({ marginTop: top, borderTop: "1px solid rgba(255,255,255,.07)", paddingTop: 20, animationDelay: delay ? `${delay}ms` : undefined });

/** Each fact's icon in a hue of its own, so the list is told apart at a glance */
const HUE = { exp: "#8C9EFF", level: "#7CCFA4", roles: "#C9B8FF", edu: "#E6C17A", cert: "#F09AB8", team: "#7FD1C1", deal: "#B9C96B", city: "#F0A35E", lang: "#6CCBE0", link: "#A9B4C6" };

function FactIcon({ hue, children }: { hue: string; children: React.ReactNode }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={hue} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

const DEGREE: Record<NonNullable<Facts["education"]>["degree"], string> = { magister: "Magister", inżynier: "Inżynier", licencjat: "Licencjat", technik: "Technik", doktor: "Doktor" };
const CONTRACT: Record<string, string> = { b2b: "B2B", uop: "Umowa o pracę", uz: "Zlecenie lub dzieło" };
const LINK: Record<string, string> = { github: "GitHub", gitlab: "GitLab", bitbucket: "Bitbucket", linkedin: "LinkedIn", stackoverflow: "Stack Overflow", behance: "Behance", dribbble: "Dribbble", medium: "Medium", kaggle: "Kaggle", devto: "DEV" };

/** Where the profile's roles come from, as its row says it in the app */
export function roleSourceOf(p: Facts): string {
  return p.roles_from === "stack" ? "z technologii, których używasz" : "z tytułów stanowisk";
}

/** A row of the profile: the coloured icon and the label, the value, where it comes from */
function Fact({ hue, icon, label, value, source, ...rest }: { hue: string; icon: React.ReactNode; label: string; value: React.ReactNode; source: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className="a-fact" {...rest}>
      <dt style={DT}>
        <FactIcon hue={hue}>{icon}</FactIcon>
        {label}
      </dt>
      <dd style={DD}>{value}</dd>
      <dd className="src" style={SRC}>
        {source}
      </dd>
    </div>
  );
}

type HoverProps = { onHover: (key: string | null) => void };

/** What the new CV says that the old one did not; unfolds once the new one is read */
export function Diff({ open, since, diff, onHover }: HoverProps & { open: boolean; since: string; diff: Changes }) {
  return (
    <div className={`a-fold2${open ? "" : " shut"}`}>
      <div>
        <section aria-labelledby="a-h-diff" style={{ borderTop: "1px solid #2B2924", padding: "22px 0 36px" }}>
          <div style={{ ...HEAD, paddingBottom: 14 }}>
            <h2 id="a-h-diff" style={H2}>
              Co się zmieniło
            </h2>
            <span className="w-mono" style={SIDE}>
              względem CV z {since}
            </span>
          </div>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, borderBottom: "1px solid #22201C" }}>
            {diff.lines.map((x) => (
              <li key={x.name} className="c-diff" onMouseEnter={() => onHover(x.name)} onMouseLeave={() => onHover(null)}>
                <span className="w-mono" aria-hidden="true" style={{ fontSize: 14, color: x.color }}>
                  {x.sign}
                </span>
                <span style={{ fontSize: 15, fontWeight: 600, color: "#EFECE5" }}>{x.name}</span>
                <span className="wh" style={{ minWidth: 0, fontSize: 14, color: "#B5B0A6" }}>
                  {x.what}
                </span>
                <span className="dt2 w-mono" style={{ fontSize: 12, textAlign: "right", color: "#8C877D" }}>
                  {x.detail}
                </span>
              </li>
            ))}
          </ul>
          {diff.lines.length ? null : <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "#B5B0A6" }}>To CV mówi to samo co poprzednie: te same technologie, lata i poziom.</p>}
          {diff.note ? <p style={{ margin: "14px 0 0", maxWidth: 560, fontSize: 14, lineHeight: 1.5, color: "#B5B0A6", textWrap: "pretty" }}>{diff.note}</p> : null}
          {diff.same && diff.lines.length ? (
            <p className="w-mono" style={{ margin: "8px 0 0", fontSize: 12, lineHeight: 1.5, color: "#8C877D" }}>
              {diff.same}
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}

/** The profile the CV gives; each fact outlines its place on the sheet when pointed at */
export function Profile({ profile: p, years, roleSource, onHover }: HoverProps & { profile: Facts; years: number; roleSource: string }) {
  const over = (key: string) => ({ onMouseEnter: () => onHover(key), onMouseLeave: () => onHover(null) });
  // The language row is headed by the first foreign one; the others stand beside it
  const lead = p.languages.find((l) => l.level !== "ojczysty") ?? p.languages[0];
  const others = p.languages.filter((l) => l !== lead).map((l) => `${l.name} ${l.level}`.trim());
  const levelFrom = p.level_from === "title" ? "z tytułu CV" : p.level_from === "role" ? "z tytułów stanowisk" : "z lat pracy";
  // Years of work outside IT stand beside the IT ones, which are what counts; positions in IT only
  const outside = Math.max(0, (p.years_all ?? p.years) - p.years);
  const positions = p.positions_it || p.positions;
  const edu = p.education;
  const certs = p.certs ?? [];
  const links = p.links ?? [];
  return (
    <section className="a-res" aria-labelledby="a-h-prof" style={{ borderTop: "1px solid rgba(255,255,255,.07)", paddingTop: 20 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 16, paddingBottom: 14 }}>
        <h2 id="a-h-prof" style={H2}>
          Profil z CV
        </h2>
        <span style={{ fontSize: 15, fontWeight: 600, color: "#EFECE5" }}>{p.name}</span>
      </div>
      <dl className="a-facts" style={{ margin: 0 }}>
        <Fact
          {...over("@dates")}
          hue={HUE.exp}
          icon={
            <>
              <rect x="3" y="7" width="18" height="13" rx="2" />
              <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            </>
          }
          label="Doświadczenie"
          value={p.positions ? `${years} ${plural(years, ["rok", "lata", "lat"])}${outside ? " w IT" : ""}` : "–"}
          source={p.positions ? `od ${p.since} · ${positions} ${plural(positions, ["stanowisko", "stanowiska", "stanowisk"])}${outside ? ` · i ${outside} ${plural(outside, ["rok", "lata", "lat"])} poza IT` : ""}` : "brak dat przy stanowiskach"}
        />
        <Fact
          {...over("@level")}
          hue={HUE.level}
          icon={
            <>
              <path d="M4 20h16" />
              <path d="M7 16V11" />
              <path d="M12 16V7" />
              <path d="M17 16V4" />
            </>
          }
          label="Poziom"
          value={p.level || "–"}
          source={
            !p.level ? (
              "nie wynika z CV"
            ) : p.level_from === "years" || !p.level_by_years ? (
              levelFrom
            ) : p.level_by_years === p.level ? (
              <>
                {levelFrom} · <span style={{ color: "#7CCFA4" }}>zgodne z datami</span>
              </>
            ) : (
              <>
                {levelFrom} · <span style={{ color: "#C98A52" }}>z dat: {p.level_by_years}</span>
              </>
            )
          }
        />
        <Fact
          {...over("@roles")}
          hue={HUE.roles}
          icon={
            <>
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21a8 8 0 0 1 16 0" />
            </>
          }
          label="Role"
          value={p.roles.join(" · ") || "–"}
          source={roleSource}
        />
        {/* What the CV tells besides: a row only where it tells it */}
        {edu ? (
          <Fact
            hue={HUE.edu}
            icon={
              <>
                <path d="M2 9l10-5 10 5-10 5Z" />
                <path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5" />
              </>
            }
            label="Wykształcenie"
            value={`${DEGREE[edu.degree] ?? cap(edu.degree)}${edu.field ? ` · ${edu.field}` : ""}`}
            source={[edu.school, edu.ongoing ? "w trakcie" : edu.end || ""].filter(Boolean).join(" · ")}
          />
        ) : null}
        {certs.length ? (
          <Fact
            hue={HUE.cert}
            icon={
              <>
                <circle cx="12" cy="9" r="5" />
                <path d="M9 13.5 8 21l4-2 4 2-1-7.5" />
              </>
            }
            label={certs.length > 1 ? "Certyfikaty" : "Certyfikat"}
            value={certs.map((c) => c.name).join(", ")}
            source={[...new Set(certs.map((c) => c.year).filter(Boolean))].join(", ")}
          />
        ) : null}
        {p.team ? (
          <Fact
            hue={HUE.team}
            icon={
              <>
                <circle cx="9" cy="8" r="3.5" />
                <path d="M3 20a6 6 0 0 1 12 0" />
                <path d="M16 4.5a3.5 3.5 0 0 1 0 7" />
                <path d="M18 14a6 6 0 0 1 3 6" />
              </>
            }
            label="Zespół"
            value={p.team.led ? `prowadzisz ${p.team.size} ${plural(p.team.size, ["osobę", "osoby", "osób"])}` : `${p.team.size} ${plural(p.team.size, ["osoba", "osoby", "osób"])}`}
            source="z opisu stanowiska"
          />
        ) : null}
        {p.contract ? (
          <Fact
            hue={HUE.deal}
            icon={
              <>
                <path d="M7 3h7l5 5v13H7z" />
                <path d="M14 3v5h5" />
                <path d="M10 13h6M10 17h4" />
              </>
            }
            label="Umowa"
            value={CONTRACT[p.contract] ?? p.contract}
            source={p.contract_at ? `w ${p.contract_at}` : "z opisu stanowiska"}
          />
        ) : null}
        <Fact
          {...over("@city")}
          hue={HUE.city}
          icon={
            <>
              <path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z" />
              <circle cx="12" cy="10" r="3" />
            </>
          }
          label="Miasto"
          value={p.city || "–"}
          source={p.city ? "z nagłówka CV" : "nie ma go w CV"}
        />
        <Fact
          {...over("@lang")}
          hue={HUE.lang}
          icon={
            <>
              <circle cx="12" cy="12" r="9" />
              <path d="M3 12h18" />
              <path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18Z" />
            </>
          }
          label={lead ? cap(lead.name) : "Języki"}
          value={lead ? lead.level || "bez poziomu" : "–"}
          source={lead ? others.join(", ") : "nie ma ich w CV"}
        />
        {links.length ? (
          <Fact
            hue={HUE.link}
            icon={
              <>
                <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
                <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
              </>
            }
            label="Linki"
            value={links.map((l) => LINK[l.kind] ?? cap(l.kind)).join(" · ")}
            source={links.map((l, i) => (
              <span key={l.url}>
                {i ? ", " : null}
                <a href={`https://${l.url}`} target="_blank" rel="noopener noreferrer" className="a-lnk" style={{ textDecoration: "none" }}>
                  {l.url}
                </a>
              </span>
            ))}
          />
        ) : null}
      </dl>
    </section>
  );
}

type TechProps = HoverProps & {
  app: boolean;
  skills: Skill[];
  /** What the search is after: picked with the ticks in the first run, tagged "szukasz" in the app */
  picks: Record<string, boolean>;
  onPick: (name: string) => void;
  /** A newer CV was read: what it adds (`freshOf`, by name) is tagged */
  fresh: boolean;
  freshOf: Record<string, string>;
  /** How many more were found and wait below to be confirmed */
  unsure: number;
  /** The longest any of them was used: the bars are drawn against it */
  maxMonths: number;
  open: string | null;
  onOpen: (name: string | null) => void;
  all: boolean;
  onAll: () => void;
};

const TAG: React.CSSProperties = { fontSize: 12, color: "#8C877D", whiteSpace: "nowrap" };
const RATED: Record<string, string> = { advanced: "zaawansowany", good: "dobry" };

/** The word beside a technology: how the reading knows it, when not from a job's own lines (then, as before, until when) */
function SourceTag({ s }: { s: Skill }) {
  const src = s.source;
  const tag = (text: string, color = "#8C877D") => (
    <span className="w-mono" style={{ ...TAG, color }}>
      {text}
    </span>
  );
  if (s.months > 0) {
    if (src?.kind === "via") return tag(`z ${src.of}`, "#8C9EFF");
    if (src?.kind === "title") return tag("z tytułu", "#8C9EFF");
    if (src?.kind === "domain") return tag("z branży", "#8C9EFF");
    return s.now ? null : tag(`do ${s.last}`);
  }
  switch (src?.kind) {
    case "stated":
      return tag(`${src.of} wg CV`, "#7CCFA4");
    case "rated":
      return tag(RATED[src.of] ?? src.of, "#7CCFA4");
    case "basic":
      return tag("podstawy", "#C98A52");
    case "via":
      return tag(`z ${src.of}`, "#8C9EFF");
    case "cert":
      return tag("certyfikat", "#C9B8FF");
    case "listed":
      return tag("z listy");
    default:
      return tag("bez dat");
  }
}

/** What opens under a technology used at a job, before where it is listed: how it was found when not named there */
function datedWhy(s: Skill): string {
  const src = s.source;
  if (src?.kind === "via") return `Nie jest wpisana wprost: wynika z ${src.of} przy stanowisku. `;
  if (src?.kind === "title") return "Wynika z nazwy stanowiska. ";
  if (src?.kind === "domain") return "Wynika z branży firmy. ";
  return "";
}

/** What opens under a technology listed without dates: why it is in the profile */
function undatedWhy(s: Skill): string {
  const src = s.source;
  switch (src?.kind) {
    case "stated":
      return `Przy żadnym stanowisku, ale piszesz przy niej: ${src.of}.`;
    case "rated":
      return `Przy żadnym stanowisku, ale piszesz przy niej poziom: ${RATED[src.of] ?? src.of}.`;
    case "basic":
      return "Piszesz przy niej, że znasz ją w podstawach.";
    case "via":
      return `Nie ma jej przy żadnym stanowisku: wynika z ${src.of} w CV.`;
    case "cert":
      return `Z certyfikatu ${src.of}, przy żadnym stanowisku.`;
    default:
      return "Bez dat: jest w CV, ale przy żadnym stanowisku. Trafi do profilu bez lat.";
  }
}

/** The technologies with their years; a row opens the evidence: where in the CV each was found */
export function Technologies({ app, skills, picks, onPick, fresh, freshOf, unsure, maxMonths, open, onOpen, all, onAll, onHover }: TechProps) {
  const count = Object.keys(picks).length;
  const full = count >= MAX_FOCUS;
  const dated = skills.filter((s) => s.months > 0).length;
  // More than the list: what was found but waits below to be confirmed counts too
  const found = skills.length + unsure;
  const list = all ? skills : skills.slice(0, SHOWN);
  return (
    <section className="a-res" aria-labelledby="a-h-tech" style={section(90)}>
      <div style={HEAD}>
        <h2 id="a-h-tech" style={H2}>
          Technologie
        </h2>
        <span className="w-mono" style={SIDE}>
          {`${found} ${plural(found, ["znaleziona", "znalezione", "znalezionych"])} · ${dated} z latami · ${skills.length - dated} bez dat`}
        </span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "6px 16px", marginTop: 6, paddingBottom: 14 }}>
        {app ? (
          <>
            <p style={{ margin: 0, maxWidth: 440, fontSize: 14, lineHeight: 1.5, color: "#B5B0A6", textWrap: "pretty" }}>Lata liczymy z dat przy stanowiskach. Z tą listą porównujemy wymagania każdej oferty.</p>
            <Link to={PATHS.myRequirements} className="a-lnk w-f" style={{ display: "inline-flex", alignItems: "center", minHeight: 44, margin: "-11px 0", borderRadius: 8, fontSize: 14, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>
              Zmień, w czym szukasz
            </Link>
          </>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "#B5B0A6" }}>Zaznacz do {MAX_FOCUS}, w których chcesz pracować. Od nich zacznie się wyszukiwanie.</p>
            <span className="w-mono" aria-live="polite" style={{ fontSize: 13, color: "#93A5FF" }}>
              {count} z {MAX_FOCUS}
            </span>
          </>
        )}
      </div>

      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {/* Keyed by place, as on the board: when the newer CV changes the list, rows change their text instead of drawing their bars again */}
        {list.map((s, i) => {
          const on = !!picks[s.name];
          const off = !app && !on && full;
          const isOpen = open === s.name;
          const dated = s.months > 0;
          return (
            <li key={i} className="a-item" onMouseEnter={() => onHover(s.name)} onMouseLeave={() => onHover(null)}>
              <div className="a-row">
                {app ? null : (
                  <button
                    type="button"
                    className={`a-tg w-f${on ? " on" : ""}${off ? " off" : ""}`}
                    aria-pressed={on}
                    aria-label={on ? `Nie szukam w ${s.name}` : `Szukam pracy w ${s.name}`}
                    title={off ? `Masz już ${MAX_FOCUS}: odznacz którąś, żeby wybrać tę` : undefined}
                    onClick={() => onPick(s.name)}
                  >
                    <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  </button>
                )}
                <button type="button" className="a-open w-f" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? null : s.name)}>
                  <span style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 9px", minWidth: 0 }}>
                    <span className="a-nm" style={{ fontSize: 15, fontWeight: 600, color: on ? "#FFFFFF" : "#EFECE5" }}>
                      {s.name}
                    </span>
                    <SourceTag s={s} />
                    {app && on ? (
                      <span className="w-mono" style={{ fontSize: 12, color: "#93A5FF" }}>
                        szukasz
                      </span>
                    ) : null}
                    {fresh && freshOf[s.name] ? (
                      <span className="w-mono" style={{ fontSize: 12, color: "#7CCFA4" }}>
                        {freshOf[s.name]}
                      </span>
                    ) : null}
                  </span>
                  <span className="bar" aria-hidden="true" style={{ display: "block", height: 4, borderRadius: 2, background: "#22201C", overflow: "hidden" }}>
                    <span
                      className="a-fill"
                      style={{ display: "block", height: "100%", width: dated ? `${Math.max(4, Math.round((s.months / maxMonths) * 100))}%` : "0%", borderRadius: 2, background: on ? "#4460F0" : "#57534A", animationDelay: `${Math.min(i, 12) * 40}ms` }}
                    />
                  </span>
                  <span style={{ fontSize: 14, fontWeight: 600, textAlign: "right", whiteSpace: "nowrap", color: "#B5B0A6" }}>{s.years}</span>
                  <svg className="a-chev" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8C877D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ justifySelf: "end" }}>
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              </div>
              <div className={`a-fold2${isOpen ? "" : " shut"}`}>
                <div>
                  {/* Where it was found: a small table, one post a line (company, dates, how long, named or implied) */}
                  <div className="a-ev" style={{ margin: app ? "2px 0 14px" : "2px 0 14px 40px" }}>
                    {s.where.length ? (
                      <div className="a-evt">
                        {s.where.map((w, wi) => (
                          <div key={wi} className="a-evr">
                            <span className="co">{w.company}</span>
                            <span className="sub">
                              <span className="dt w-mono">{w.dates}</span>
                              <span aria-hidden="true">·</span>
                              <span className="ln">{w.length}</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <span className="nt">
                      {dated
                        ? `${datedWhy(s)}${s.listed ? "Jest też w sekcji Umiejętności" : "Nie ma w sekcji Umiejętności"}${s.now ? " · używasz teraz" : ` · ostatnio w ${s.last}`}${s.credit !== undefined ? "." : ""}`
                        : undatedWhy(s)}
                      {s.credit !== undefined ? (
                        <>
                          {" "}
                          Do dopasowania liczymy ją w <span style={{ fontWeight: 600, color: "#B5B0A6" }}>{Math.round(s.credit * 100)}%</span>.
                        </>
                      ) : null}
                    </span>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {skills.length > SHOWN ? (
        <button type="button" className="a-more w-f" aria-expanded={all} onClick={onAll} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, marginTop: 4, padding: "0 4px", border: 0, borderRadius: 8, background: "transparent", color: "#B5B0A6", font: "inherit", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
          {all ? "Pokaż mniej" : `Pokaż wszystkie (${skills.length})`}
        </button>
      ) : null}
    </section>
  );
}

/** What the matched offers name and the CV lacks, most often first; nothing lacking, nothing shown */
export function Gaps({ gaps }: { gaps: GapList }) {
  if (!gaps.items.length) return null;
  return (
    <section className="a-res" aria-labelledby="a-h-gap" style={section(140)}>
      <div style={HEAD}>
        <h2 id="a-h-gap" style={H2}>
          Czego najczęściej brakuje
        </h2>
        <span className="w-mono" style={SIDE}>
          w {gaps.offers} {plural(gaps.offers, ["Twojej ofercie", "Twoich ofertach", "Twoich ofertach"])}
        </span>
      </div>
      <p style={{ margin: "6px 0 0", maxWidth: 560, paddingBottom: 14, fontSize: 14, lineHeight: 1.5, color: "#B5B0A6", textWrap: "pretty" }}>
        Technologie, które oferty wymieniają, a Twoje CV nie. Jeśli którąś znasz, dopisz ją w CV: przestanie być brakiem we wszystkich tych ofertach naraz.
      </p>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, borderBottom: "1px solid #22201C" }}>
        {gaps.items.map((g, i) => {
          const nice = g.offers - g.required;
          return (
            <li key={g.name} className="c-gap">
              <span style={{ fontSize: 15, fontWeight: 600, color: "#EFECE5" }}>{g.name}</span>
              <span className="bar" aria-hidden="true" style={{ display: "block", height: 4, borderRadius: 2, background: "#22201C", overflow: "hidden" }}>
                <span className="a-fill" style={{ display: "block", height: "100%", width: `${Math.round((g.offers / gaps.offers) * 100)}%`, borderRadius: 2, background: "#C98A52", animationDelay: `${i * 60}ms` }} />
              </span>
              <span style={{ fontSize: 14, fontWeight: 600, textAlign: "right", whiteSpace: "nowrap", color: "#EFECE5" }}>
                {g.offers} {plural(g.offers, ["oferta", "oferty", "ofert"])}
              </span>
              <span className="how w-mono" style={{ fontSize: 12, textAlign: "right", whiteSpace: "nowrap", color: "#8C877D" }}>
                {`wymagana w ${g.required}${nice ? ` · atut w ${nice}` : ""}`}
              </span>
              {g.have ? (
                <span className="hint" style={{ fontSize: 13, lineHeight: 1.5, color: "#B5B0A6" }}>
                  W CV masz <span style={{ fontWeight: 600, color: "#EFECE5" }}>{g.have}</span>. Jeśli to znasz, wystarczy dopisać.
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="w-mono" style={{ margin: "12px 0 0", fontSize: 12, lineHeight: 1.5, color: "#8C877D" }}>
        Liczone z ofert, które przeszły Twoje wymagania. Zmienia się z każdym szukaniem.
      </p>
    </section>
  );
}

type ConfirmProps = HoverProps & {
  app: boolean;
  checks: Check[];
  /** The ones switched on, by the question's key */
  on: Record<string, true>;
  onToggle: (key: string) => void;
};

/** What the reading found but is unsure of (named once, with "trochę"; used long ago). Each joins the profile only when switched on */
export function Confirm({ app, checks, on, onToggle, onHover }: ConfirmProps) {
  if (!checks.length) return null;
  return (
    <section className="a-res" aria-labelledby="a-h-chk" style={section(180)}>
      <div style={HEAD}>
        <h2 id="a-h-chk" style={H2}>
          Do potwierdzenia
        </h2>
        <span className="w-mono" style={SIDE}>
          {checks.length} {plural(checks.length, ["pozycja", "pozycje", "pozycji"])}
        </span>
      </div>
      <p style={{ margin: "6px 0 14px", fontSize: 14, lineHeight: 1.5, color: "#B5B0A6" }}>Znalezione w CV, ale niepewne. Nie trafią do profilu, dopóki ich nie włączysz.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {checks.map((c) => {
          const isOn = !!on[c.key];
          const names = c.names.join(", ");
          // The reason as the reading words it, without its closing question: the switch beside it asks that
          const why = cap(c.why.replace(/\s*Dodać[^?]*\?\s*$/, ""));
          const span = c.years ? ` · ${c.years} ${plural(c.years, ["rok", "lata", "lat"])}` : "";
          return (
            <div key={c.key} className={`a-ask${isOn ? " on" : ""}`} onMouseEnter={() => onHover(c.names[0])} onMouseLeave={() => onHover(null)}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: "1 1 220px", minWidth: 0 }}>
                <span style={{ fontSize: 15, fontWeight: 600, color: "#EFECE5" }}>{names}</span>
                <span style={{ fontSize: 13, lineHeight: 1.5, color: "#8C877D", textWrap: "pretty" }}>{why}</span>
                {app && isOn ? (
                  <span className="w-mono w-pop" style={{ fontSize: 12, lineHeight: 1.5, color: "#7CCFA4" }}>
                    Zapisane. Oceny ofert liczą już {names}.
                  </span>
                ) : null}
              </div>
              <button type="button" role="switch" className="a-swb w-f" aria-checked={isOn} onClick={() => onToggle(c.key)} style={{ flex: "none", display: "inline-flex", alignItems: "center", gap: 12, minHeight: 44, margin: "-6px 0", padding: "0 2px", border: 0, borderRadius: 8, background: "transparent", color: isOn ? "#EFECE5" : "#B5B0A6", font: "inherit", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                <span>{isOn ? `W profilu${span}` : `Dodaj${span}`}</span>
                <span className="a-sw" aria-hidden="true">
                  <i />
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** What the CV says the person is only learning: shown so they see it was read, never counted */
export function Learning({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <section className="a-res" aria-labelledby="a-h-learn" style={section(115)}>
      <div style={HEAD}>
        <h2 id="a-h-learn" style={H2}>
          Czego się uczysz
        </h2>
        <span className="w-mono" style={SIDE}>
          nie liczymy do ofert
        </span>
      </div>
      <p style={{ margin: "6px 0 0", maxWidth: 560, paddingBottom: 14, fontSize: 14, lineHeight: 1.5, color: "#B5B0A6", textWrap: "pretty" }}>
        CV mówi, że dopiero je poznajesz. Nie dajemy za nie punktów, dopóki nie pojawią się przy stanowisku albo w umiejętnościach.
      </p>
      <ul className="a-tags" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: 6, fontSize: 13, lineHeight: 1.5, color: "#8C877D" }}>
        {items.map((item) => (
          <li key={item} className="dash">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Tools the CV lists that the dictionary does not know yet: they do not count, and the person should know why */
export function Unknown({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <section className="a-res" aria-labelledby="a-h-unk" style={section(130)}>
      <div style={HEAD}>
        <h2 id="a-h-unk" style={H2}>
          Tych nie znamy
        </h2>
        <span className="w-mono" style={SIDE}>
          jeszcze
        </span>
      </div>
      <p style={{ margin: "6px 0 0", maxWidth: 560, paddingBottom: 14, fontSize: 14, lineHeight: 1.5, color: "#B5B0A6", textWrap: "pretty" }}>
        Wyglądają na narzędzia, ale słownik ich jeszcze nie zna, więc nie wpływają na dopasowanie.
      </p>
      <ul className="a-tags" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: 6, fontSize: 13, lineHeight: 1.5, color: "#B5B0A6" }}>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

/** What the CV says besides technologies (leading people, ways of working, domains) */
export function Beyond({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <section className="a-res" aria-labelledby="a-h-more" style={section(260)}>
      <div style={HEAD}>
        <h2 id="a-h-more" style={H2}>
          Poza technologiami
        </h2>
        <span className="w-mono" style={SIDE}>
          nie wpływa na dopasowanie
        </span>
      </div>
      <ul className="a-tags" style={{ listStyle: "none", margin: "14px 0 0", padding: 0, display: "flex", flexWrap: "wrap", gap: 6, fontSize: 13, lineHeight: 1.5, color: "#B5B0A6" }}>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

/** The tab's closing word: there is no editing by hand, the CV is the source */
export function Missing() {
  return (
    <section className="a-res" aria-labelledby="a-h-miss" style={section(340)}>
      <div style={HEAD}>
        <h2 id="a-h-miss" style={H2}>
          Czegoś tu brakuje?
        </h2>
        <span className="w-mono" style={SIDE}>
          bez ręcznych poprawek
        </span>
      </div>
      <p style={{ margin: "12px 0 0", maxWidth: 560, fontSize: 15, lineHeight: 1.55, color: "#B5B0A6", textWrap: "pretty" }}>
        Dopisz to w CV i wgraj je jeszcze raz. Czytamy tylko to, co przeczyta rekruter: czego nie ma w CV, tego nie ma też dla niego.
      </p>
    </section>
  );
}
