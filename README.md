# rpjob

Prywatny agregator ofert pracy w IT: pobiera ogłoszenia z No Fluff Jobs, JustJoin.it i solid.jobs, czyta Twoje CV i układa oferty od najlepiej
dopasowanej. Backend: FastAPI + Postgres (`backend/`). Frontend: React + Vite (`frontend/`). Makiety widoków i zasady ich
przenoszenia: `design/`.

## Uruchomienie lokalne

Potrzebne: Docker Desktop (uruchomiony) i Node 22+.

```bash
node dev.cjs twoj@adres.pl
```

To jedno polecenie:

- stawia w Dockerze bazę, API (`127.0.0.1:8010`) i workera; API samo się przeładowuje po zmianie w `backend/src`,
- zakłada konto dla podanego adresu (jeśli go nie ma),
- uruchamia frontend lokalnie na Vite (`http://localhost:5173`) i otwiera go w przeglądarce; zmiany w `frontend/src`
  widać od razu.

Logowanie: podany adres i kod **000000** (tylko lokalnie; maile z kodami nie są wysyłane).

- `node dev.cjs` (bez adresu) otwiera konto przykładowe: `http://localhost:5173/demo`.
- `node dev.cjs twoj@adres.pl --fetch` dodatkowo pobiera w tle oferty ze wszystkich portali (pierwszy raz trwa długo;
  bez tego worker pobiera je raz dziennie o 18:00).
- Zatrzymanie: Ctrl+C kończy frontend; backend: `docker compose --profile full down`.

## Sprawdzanie zmian

| Co | Polecenie |
|---|---|
| Testy backendu (potrzebna baza z Dockera) | `cd backend && .venv/Scripts/python -m pytest tests -q` |
| Lint backendu | `cd backend && .venv/Scripts/ruff check src tests` |
| Typy i build frontendu | `cd frontend && npm run build` |
| Przejście przez całą aplikację w przeglądarce | opis w `design/PORTING.md` („Checking your work") |

Poza Windows zamiast `.venv/Scripts/` jest `.venv/bin/`. To samo (lint, testy, build) robi CI przy każdym pushu na `main`
i `develop`.

## Praca nad kodem

Zmiany idą na gałąź `develop`. Co jest do zrobienia i w jakiej kolejności: [ROADMAP.md](ROADMAP.md).
