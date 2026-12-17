import re
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

# backend/src/rpjob/config.py -> repository root
REPO_ROOT = Path(__file__).resolve().parents[3]


def _split(value: object) -> object:
    if isinstance(value, str):
        return [v.strip() for v in value.split(",") if v.strip()]
    return value


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(REPO_ROOT / ".env", ".env"), env_file_encoding="utf-8", extra="ignore"
    )

    database_url: str = "postgresql+psycopg://rpjob:rpjob@127.0.0.1:5434/rpjob"

    timezone: str = "Europe/Warsaw"
    #: Hours the worker fetches offers at (comma-separated in the environment). Once a day, at 18:00: nine in ten
    #: adverts of a day are up by then (the portals publish from 8 to 17), and the fetch is done before the evening
    fetch_hours: Annotated[list[int], NoDecode] = [18]

    #: Detail pages (the advert's text: requirements, tasks, benefits) are fetched only for these categories.
    #: Empty = every IT category, on every portal. The list itself always covers all of IT.
    detail_categories: Annotated[list[str], NoDecode] = []
    #: At most this many detail pages from one portal in one run (a first run after a long break has thousands to read)
    max_details_per_run: int = 4000
    #: This many detail pages failing one after another end the round: the portal is refusing us, not one advert
    detail_failures_stop: int = 12
    #: An unchanged offer's detail is fetched again after this many days
    detail_refresh_days: int = 7

    http_min_delay_s: float = 0.6
    http_max_delay_s: float = 1.2
    http_timeout_s: float = 60.0
    user_agent: str = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"
    )

    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    #: Where the app is opened: writes must come from here (or cors_origins), invite links point
    #: here. https:// means production: secure cookies, no API docs, SECRET_KEY required
    app_url: str = "http://localhost:5173"

    #: Keys the e-mailed codes. Required in production; left out locally, a random one is made at
    #: start (codes under way die on restart)
    secret_key: SecretStr | None = None
    #: "console": e-mails go to the API's log (localhost only; in production nothing is sent);
    #: "resend": sent through Resend's API (resend.com, the domain verified there)
    mail_backend: Literal["console", "resend"] = "console"
    mail_from: str = "rpjob <no-reply@localhost>"
    resend_api_key: SecretStr | None = None
    #: The client's address from this header (behind Cloudflare: "cf-connecting-ip"). Only set it
    #: when nothing can reach the API but through the proxy that writes it
    client_ip_header: str | None = None
    #: Stops every sign-in (rpjob lockdown says when to use it)
    auth_paused: bool = False
    #: Local only (the API refuses to start with it in production): six digits that sign in
    #: instead of the e-mailed ones, so a local walk-through needs no mailbox. A code must still
    #: have been asked for, and the address must still be one that may sign in
    dev_login_code: str | None = None
    #: Local only (refused in production too): opens /api/dev, which puts the sample account in
    #: place and signs it in. The app's /demo page and the browser checks in design/tools use it
    dev_tools: bool = False

    @property
    def production(self) -> bool:
        return self.app_url.startswith("https://")

    @property
    def session_cookie(self) -> str:
        # __Host-: only over https, only this host, the whole site - no subdomain can set it
        return "__Host-rpjob_session" if self.production else "rpjob_session"

    @property
    def allowed_origins(self) -> set[str]:
        return {self.app_url.rstrip("/"), *(o.rstrip("/") for o in self.cors_origins)}

    @field_validator("fetch_hours", "detail_categories", "cors_origins", mode="before")
    @classmethod
    def _lists(cls, value: object) -> object:
        return _split(value)

    @field_validator("secret_key", "resend_api_key", "client_ip_header", "dev_login_code", mode="before")
    @classmethod
    def _empty_is_unset(cls, value: object) -> object:
        # "SECRET_KEY=" left empty in .env must not become an empty key that counts as set
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("dev_login_code")
    @classmethod
    def _six_digits(cls, value: str | None) -> str | None:
        if value is not None and not re.fullmatch(r"\d{6}", value):
            raise ValueError("DEV_LOGIN_CODE must be six digits, like the code it stands in for")
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
