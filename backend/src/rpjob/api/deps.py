"""Request dependencies: the database session, and the signed-in user every route but the ways in
stands behind (rpjob.api.auth has those, and the list of them: PUBLIC_PATHS).

The guard lives here, not in api.auth, so the routers can ask for CurrentUser without importing
the sign-in routes.
"""

from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from rpjob.config import get_settings
from rpjob.db import get_session
from rpjob.models import User
from rpjob.services import accounts

DbSession = Annotated[Session, Depends(get_session)]


def current_user(request: Request, s: DbSession) -> User:
    """The signed-in user, or 401. Every route but PUBLIC_PATHS depends on it (tests/test_auth.py
    checks that none is left out)."""
    token = request.cookies.get(get_settings().session_cookie)
    found = accounts.session_for(s, token) if token else None
    if found is None:
        raise HTTPException(401, "Not signed in")
    return found[1]


CurrentUser = Annotated[User, Depends(current_user)]
