"""The API: everything under /api, for the app on Cloudflare (and Vite locally)."""

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from rpjob import __version__
from rpjob.api import api_router, cv, dev
from rpjob.api.auth import BodyLimit, OriginCheck, SecurityHeaders
from rpjob.config import get_settings
from rpjob.services.accounts import server_secret

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger(__name__)


def create_app() -> FastAPI:
    settings = get_settings()
    if settings.production:
        server_secret()  # no SECRET_KEY: fail now, not at the first sign-in
        if settings.dev_login_code is not None:
            # It signs in without the mailbox: for a local walk-through, never where real people are
            raise RuntimeError("DEV_LOGIN_CODE must not be set in production")
        if settings.dev_tools:
            # /api/dev signs the sample account in for whoever asks
            raise RuntimeError("DEV_TOOLS must not be on in production")
    else:
        if settings.dev_login_code is not None:
            log.warning("DEV_LOGIN_CODE is set: it signs in instead of the e-mailed code (local use only)")
        if settings.dev_tools:
            log.warning("DEV_TOOLS is on: /api/dev signs the sample account in for whoever asks (local use only)")
    # The schema and its pages only locally: in production nothing but the ways in is open
    docs = not settings.production
    app = FastAPI(
        title="rpjob",
        version=__version__,
        docs_url="/docs" if docs else None,
        redoc_url="/redoc" if docs else None,
        openapi_url="/openapi.json" if docs else None,
    )
    # A CV is the longest thing the app takes: nothing longer is read, signed in or not. Innermost,
    # so its refusal goes out with the same headers as any other answer
    app.add_middleware(BodyLimit, max_bytes=cv.MAX_BODY, detail=cv.TOO_BIG)
    # The offers of a search are a long answer of repeating text
    app.add_middleware(GZipMiddleware, minimum_size=2000)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    # Added later = stands further out: the headers go on every answer, a write from another site
    # is turned away before anything else looks at it
    app.add_middleware(OriginCheck, allowed=settings.allowed_origins)
    app.add_middleware(SecurityHeaders, production=settings.production)
    app.include_router(api_router, prefix="/api")
    if settings.dev_tools:
        app.include_router(dev.router, prefix="/api")
    return app


app = create_app()
