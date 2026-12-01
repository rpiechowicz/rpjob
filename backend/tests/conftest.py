"""The tests' database and the fixtures over it.

Tests that need Postgres ask for it by a fixture's name (`db`, `client`, `make_user`, `as_user`);
nothing here is autouse, so the ones that read CVs run with no server at all. When the server
cannot be reached, the tests that asked for it are skipped, with the reason (in CI they fail).
"""

import os
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import TYPE_CHECKING

# Point the whole app at the test database before anything reads the settings
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://rpjob:rpjob@127.0.0.1:5434/rpjob_test")
os.environ["DATABASE_URL"] = TEST_DATABASE_URL

import pytest  # noqa: E402
from sqlalchemy import create_engine, inspect, make_url, text  # noqa: E402
from sqlalchemy.exc import OperationalError  # noqa: E402

from rpjob.config import Settings, get_settings  # noqa: E402

if TYPE_CHECKING:
    from fastapi.testclient import TestClient
    from sqlalchemy.orm import Session

    from rpjob.models import User

BACKEND_DIR = Path(__file__).resolve().parents[1]

# The developer's own settings stay out of the tests, .env and shell alike: what they set for local
# runs (DEV_LOGIN_CODE, another APP_URL, a mail provider) would change what the tests check
Settings.model_config["env_file"] = None
for _name in list(os.environ):
    if _name.lower() in Settings.model_fields and _name.lower() != "database_url":
        del os.environ[_name]
get_settings.cache_clear()

# The tests wipe the database they run on: never one that is not made for them
if not (make_url(TEST_DATABASE_URL).database or "").endswith("_test"):
    raise RuntimeError("TEST_DATABASE_URL must name a database ending in _test: the tests wipe it")


def _make_database_if_missing() -> None:
    url = make_url(TEST_DATABASE_URL)
    server = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT", connect_args={"connect_timeout": 3})
    try:
        with server.connect() as conn:
            if not conn.scalar(text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": url.database}):
                conn.execute(text(f'CREATE DATABASE "{url.database}"'))
    finally:
        server.dispose()


@pytest.fixture(scope="session")
def _migrated_database() -> list[str]:
    """The test database, made if the server has none yet, its schema built through the real
    migrations, so they are tested too (down to nothing first: the downgrades as well). Gives the
    tables to empty after each test."""
    from alembic.command import downgrade, upgrade
    from alembic.config import Config

    from rpjob.db import get_engine
    from rpjob.models import Base

    url = make_url(TEST_DATABASE_URL)
    try:
        _make_database_if_missing()
    except OperationalError as exc:
        reason = str(exc.orig).strip().splitlines()[0] if exc.orig else type(exc).__name__
        if os.environ.get("CI"):
            # Where the tests are the gate, most of them skipped must not pass for all of them run
            pytest.fail(f"no Postgres for the tests at {url.host}:{url.port}: {reason}")
        pytest.skip(f"no Postgres for the tests at {url.host}:{url.port} (docker compose up -d db): {reason}")
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    # Wherever pytest was started from
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic").replace("%", "%%"))
    downgrade(cfg, "base")
    upgrade(cfg, "head")
    # From the models, so a table added later is emptied too; one whose migration is not written
    # yet is left out here and fails where it is used, which says more
    made = set(inspect(get_engine()).get_table_names())
    return [table.name for table in Base.metadata.sorted_tables if table.name in made]


@pytest.fixture
def _clean_tables(_migrated_database: list[str]) -> Iterator[None]:
    """What a test wrote is gone after it. Every fixture that reaches the database asks for this
    one, so the tests that use none of them never touch the server."""
    from rpjob.db import get_engine

    yield
    tables = ", ".join(f'"{name}"' for name in _migrated_database)
    with get_engine().begin() as conn:
        # A session a test left open would hold this back for ever: fail instead, and say so
        conn.execute(text("SET LOCAL lock_timeout = '15s'"))
        conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))


@pytest.fixture
def db(_clean_tables: None) -> "Iterator[Session]":
    """A session on the test database. The app sees what it commits; all of it is gone after the
    test. It keeps the rows it has loaded as they were: after the app changed one, `db.refresh(row)`
    before reading it."""
    from rpjob.db import get_sessionmaker

    with get_sessionmaker()() as session:
        yield session


@pytest.fixture
def client(_clean_tables: None) -> "TestClient":
    """The API as a browser with nobody signed in sees it. It sends the app's own Origin with
    every request, so its writes pass OriginCheck."""
    from fastapi.testclient import TestClient

    from rpjob.main import app

    return TestClient(app, headers={"Origin": get_settings().app_url})


@pytest.fixture
def make_user(db: "Session") -> "Callable[..., User]":
    """`make_user(email="ola@example.com", admin=False) -> User`: an account made by hand, as the
    CLI makes one. Committed; the row belongs to the `db` session."""
    from rpjob.services import accounts

    def make(email: str = "ola@example.com", admin: bool = False, name: str | None = None) -> "User":
        user = accounts.add_user(db, email, name=name, admin=admin)
        db.commit()
        return user

    return make


@pytest.fixture
def as_user(db: "Session") -> "Callable[..., TestClient]":
    """`as_user(email="ola@example.com") -> TestClient`: the API as that account's signed-in
    browser sees it. The session is started through services.accounts (no e-mail, no code) and
    its cookie is on the client, with the app's Origin. The account is made if there is none."""
    from fastapi.testclient import TestClient

    from rpjob.main import app
    from rpjob.services import accounts

    def signed_in(email: str = "ola@example.com") -> "TestClient":
        user = accounts.user_by_address(db, email) or accounts.add_user(db, email)
        token = accounts.start_session(db, user, accounts.Client())
        db.commit()
        settings = get_settings()
        return TestClient(app, cookies={settings.session_cookie: token}, headers={"Origin": settings.app_url})

    return signed_in
