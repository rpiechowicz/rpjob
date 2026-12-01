import { useQuery } from "@tanstack/react-query";
import { Link, NavLink } from "react-router";

import { api } from "@/api";
import { fetchedText } from "@/format";

import { Done } from "./Icons";

/** Aplikacje, Firmy, Profil: on the canvas, not built yet */
const LATER = ["Aplikacje", "Firmy", "Profil"];

export function Header() {
  const meta = useQuery({ queryKey: ["meta"], queryFn: api.meta, refetchInterval: 60_000 });
  return (
    <header className="top">
      <div className="wrap top-in">
      <Link to="/" className="brand">
        <i />
        <span>rpjob</span>
      </Link>
      <nav className="nav" aria-label="Główne">
        <NavLink to="/" end className={({ isActive }) => `pill${isActive ? " on" : ""}`}>
          <span>Szukaj</span>
          <span className="dot" />
        </NavLink>
        <NavLink to="/oferty" className={({ isActive }) => `pill${isActive ? " on" : ""}`}>
          <span>Oferty</span>
          <span className="dot" />
        </NavLink>
        {LATER.map((name) => (
          <span key={name} className="pill off" title="Jeszcze nie zrobione">
            <span>{name}</span>
            <span className="dot" />
          </span>
        ))}
      </nav>
      <div className="top-right">
        {meta.data && (
          <div className="fetched">
            <Done />
            <span>{meta.data.fetching ? "Pobieram oferty…" : fetchedText(meta.data.last_fetch, meta.data.next_fetch)}</span>
          </div>
        )}
        <div className="avatar" aria-label="Twoje konto">
          RP
        </div>
      </div>
      </div>
    </header>
  );
}
