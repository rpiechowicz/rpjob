"""rpjob's commands: fetch now, details, re-parse, the scheduled worker; and the accounts: add one
by hand, invite, lockdown."""

import json
import logging
from pathlib import Path

import typer
from sqlalchemy import select

from rpjob.db import get_sessionmaker
from rpjob.models import User
from rpjob.services import accounts

app = typer.Typer(no_args_is_help=True, add_completion=False)
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@app.command()
def fetch(
    skip_details: bool = typer.Option(False, help="Only the list, no detail pages"),
    max_details: int | None = typer.Option(None, help="At most this many detail pages"),
    list_file: Path | None = typer.Option(None, help="Read the NFJ list from a saved /api/posting JSON instead"),
    source: str | None = typer.Option(None, help="Only this portal (nfj, ...); every one when left out"),
) -> None:
    """Fetch the offers now (what the worker does at its hour)."""
    from rpjob.services.ingest import run_source
    from rpjob.sources import SOURCES

    if source is not None and source not in SOURCES:
        raise typer.BadParameter(f"no such portal; there are: {', '.join(SOURCES)}")
    postings = json.loads(list_file.read_text(encoding="utf-8"))["postings"] if list_file else None
    with get_sessionmaker()() as s:
        for key in [source or "nfj"] if (source or list_file) else list(SOURCES):
            run = run_source(s, key, max_details=max_details, skip_details=skip_details, postings=postings)
            typer.echo(f"{key} {run.status}: {run.stats}{' ' + run.error if run.error else ''}")


@app.command()
def details(
    max_details: int | None = typer.Option(None, "--max", help="At most this many in one round"),
    source: str | None = typer.Option(None, help="Only this portal; every one when left out"),
    until_done: bool = typer.Option(False, help="Round after round (each as big as a run takes) until none is left to read"),
) -> None:
    """Fetch the detail pages that are missing or stale."""
    from rpjob.services.ingest import fetch_details
    from rpjob.sources import SOURCES

    if source is not None and source not in SOURCES:
        raise typer.BadParameter(f"no such portal; there are: {', '.join(SOURCES)}")
    with get_sessionmaker()() as s:
        for key in [source] if source else list(SOURCES):
            while True:
                got = fetch_details(s, max_details=max_details, source=key)
                typer.echo(f"{key}: {got}")
                # A round that read nothing ends it: none is left, or every page failed
                if not until_done or not got["details"]:
                    break


@app.command()
def reparse() -> None:
    """Parse the stored detail JSON again (after changing the rules)."""
    from rpjob.services.ingest import reparse as do_reparse

    with get_sessionmaker()() as s:
        typer.echo(f"re-parsed {do_reparse(s)} details")


@app.command()
def join() -> None:
    """Join the offers that are one job on two portals (what a fetch does once the pages are read)."""
    from rpjob.services.samejob import join_same

    with get_sessionmaker()() as s:
        n = join_same(s)
        s.commit()
        typer.echo(f"{n} offers became part of another portal's offer of the same job")


@app.command()
def vocab(
    write: bool = typer.Option(False, "--write", help="Keep the learned names and spellings in taxonomy/learned.json"),
    top: int = typer.Option(40, help="How many of the still unknown tags to list"),
) -> None:
    """What the adverts' tags name and how much of it the dictionary knows; with --write it learns the rest."""
    from rpjob.models import Offer
    from rpjob.services import vocab as v

    with get_sessionmaker()() as s:
        tags = [list(m or []) + list(n or []) for m, n in s.execute(select(Offer.must_skills, Offer.nice_skills))]
    if write:
        data = v.learn(tags)
        v.write(data)
        typer.echo(f"learned {len(data['names'])} names and {len(data['spellings'])} spellings -> {v.LEARNED_FILE}")
    c = v.coverage(tags)
    typer.echo(f"{c['adverts']} adverts, {c['mentions']} skills named: {c['dictionary']} in the dictionary, {c['learned']} learned, "
               f"{c['unknown']} unknown; {c['noise']} noise tags left out; every tag known in {c['adverts_all_known']}")
    adverts, written = v.unknown_tags(tags)
    learned = v._learned()["names"]
    rest = [(written[n].most_common(1)[0][0], k) for n, k in adverts.most_common()
            if n not in learned and not v._NOISE_RE.search(n) and n not in v._learned()["spellings"]][:top]
    if rest:
        typer.echo("still unknown: " + ", ".join(f"{name} ({k})" for name, k in rest))


@app.command()
def retag() -> None:
    """Read the stored offers' tags again with the dictionary as it is now (after `vocab --write` or new names)."""
    from rpjob.models import Offer
    from rpjob.taxonomy import canonical_list

    changed = 0
    with get_sessionmaker()() as s:
        for o in s.scalars(select(Offer)):
            must = canonical_list(list(o.must_skills or []))
            nice = [x for x in canonical_list(list(o.nice_skills or [])) if x not in must]
            text = [x for x in canonical_list(list(o.text_skills or [])) if x not in must and x not in nice]
            if (must, nice, text) != (o.must_skills, o.nice_skills, o.text_skills):
                o.must_skills, o.nice_skills, o.text_skills = must, nice, text
                changed += 1
        s.commit()
    typer.echo(f"retagged {changed} offers")


@app.command()
def repay() -> None:
    """Read the stored pays again (after changing how an amount's period is read). Not a change of pay: no history."""
    from rpjob.models import Offer
    from rpjob.services.ingest import PAY_FIELDS
    from rpjob.services.normalize import pay_from_types

    n = 0
    with get_sessionmaker()() as s:
        for o in s.scalars(select(Offer).where(Offer.pay_raw.is_not(None))):
            raw = dict(o.pay_raw or {})
            if not raw:
                continue
            pay: dict = {"pay_raw": {}}
            for kind, r in raw.items():
                if not isinstance(r, dict):
                    continue
                # Read from what the advert called it, where we had read it otherwise
                written = {"period": r.get("said") or r.get("period"), "range": [r.get("min"), r.get("max")]}
                one = pay_from_types({kind: written}, r.get("currency") or "PLN")
                pay["pay_raw"] |= one["pay_raw"]
                pay |= {k: v for k, v in one.items() if k in PAY_FIELDS}
            if pay["pay_raw"] == raw:
                continue
            for k in PAY_FIELDS:
                setattr(o, k, pay.get(k))
            o.pay_raw = pay["pay_raw"]
            n += 1
        s.commit()
    typer.echo(f"read {n} pays again")


@app.command()
def worker() -> None:
    """Run the fetch schedule (FETCH_HOURS)."""
    from rpjob.worker import run

    run()


# --- accounts ---------------------------------------------------------------------------------


def _email(raw: str) -> str:
    email = accounts.normalize_email(raw)
    if email is None:
        raise typer.BadParameter(f"not an e-mail address: {raw}")
    return email


@app.command("user-add")
def user_add(
    email: str,
    name: str | None = typer.Option(None, help="How the app greets them"),
    admin: bool = typer.Option(False, "--admin", help="An admin's account"),
) -> None:
    """Make an account by hand (the first one; anyone else gets an invite)."""
    address = _email(email)
    with get_sessionmaker()() as s:
        if accounts.user_by_address(s, address) is not None:
            raise typer.BadParameter(f"{address} already has an account")
        user = accounts.add_user(s, address, name=(name or "").strip()[:120] or None, admin=admin)
        s.commit()
        typer.echo(f"account #{user.id} {user.email}{' (admin)' if user.is_admin else ''}")


@app.command()
def invite(
    email: str | None = typer.Option(None, help="Only this address may use it; default: whoever has the link"),
    note: str | None = typer.Option(None, help="Who it is for"),
    days: int = typer.Option(accounts.INVITE_DAYS, min=1, max=30, help="How long the link works"),
) -> None:
    """A one-time invite link (shown once: only its hash is kept). Send it yourself; it makes one account."""
    with get_sessionmaker()() as s:
        admin = s.scalar(select(User).where(User.is_admin).order_by(User.id).limit(1))
        made, token = accounts.create_invite(
            s,
            email=_email(email) if email else None,
            note=(note or "").strip()[:200] or None,
            created_by=admin.id if admin else None,
            days=days,
        )
        s.commit()
        typer.echo(f"invite #{made.id}, valid until {made.expires_at.astimezone():%Y-%m-%d %H:%M}:")
        typer.echo(accounts.invite_url(token))


@app.command()
def lockdown() -> None:
    """Everyone out: every session ended, every code and open invite dead.

    To keep people from signing back in, also set AUTH_PAUSED=true and restart the API."""
    with get_sessionmaker()() as s:
        sessions, codes, invites = accounts.lockdown(s)
    typer.echo(f"ended {sessions} sessions, {codes} codes, {invites} invites")


if __name__ == "__main__":
    app()
