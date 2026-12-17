"""Local tools, mounted by rpjob.main only with DEV_TOOLS on (never in production: it refuses to start).

They put the sample account in place without a mailbox: the app's /demo page fills it in through
the ordinary routes, and the browser checks in design/tools start from it. The checks also take
their own made-up accounts away, and the sign-in counters with them.
"""

from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete

from rpjob.api.auth import _set_session_cookie, client_of
from rpjob.api.deps import CurrentUser, DbSession
from rpjob.models import Application, CvDocument, Flow, RateLimit, Search, UserOffer
from rpjob.services import accounts
from rpjob.services.cv import analyze
from rpjob.services.users import cv_of, search_of

router = APIRouter(prefix="/dev", tags=["dev"])

#: The made-up CV the design's boards were drawn with (the tests read it too). It lives in the
#: package, so an installed copy of the API (the Docker image) has it as well
SAMPLE_CV = Path(__file__).with_name("cv_sample.txt")
SAMPLE_NAME = "CV_Rafal_2026.pdf"
SAMPLE_PAGES = 2
#: What such a PDF weighs; the account keeps the sample's text, not a file
SAMPLE_BYTES = 188_416


class DemoIn(BaseModel):
    email: str = Field("rafal@example.com", max_length=320)


def _sample_address(raw: str) -> str:
    """These tools touch made-up accounts only: nobody's real address ends in example.com."""
    email = accounts.normalize_email(raw)
    if email is None or not email.endswith("@example.com"):
        raise HTTPException(422, "The sample accounts live at example.com")
    return email


def _forget(s: DbSession, email: str) -> None:
    user = accounts.user_by_address(s, email)
    if user is not None:
        s.delete(user)
        s.flush()


@router.post("/forget", status_code=204)
def forget(body: DemoIn, s: DbSession) -> None:
    """A made-up account and everything of its own, gone: the browser checks start from nothing."""
    _forget(s, _sample_address(body.email))
    s.commit()


@router.post("/unlimit", status_code=204)
def unlimit(s: DbSession) -> None:
    """The counters of the sign-in limits, back to nothing: the browser checks ask for more codes
    in an hour than a person may."""
    s.execute(delete(RateLimit))
    s.commit()


@router.post("/demo", status_code=204)
def demo(body: DemoIn, request: Request, response: Response, s: DbSession) -> None:
    """The sample account as new: nothing of its own but the sample CV, and signed in."""
    email = _sample_address(body.email)
    _forget(s, email)
    user = accounts.add_user(s, email)
    text = SAMPLE_CV.read_text(encoding="utf-8")
    s.add(CvDocument(user_id=user.id, pending=False, filename=SAMPLE_NAME, content_type="application/pdf", size=SAMPLE_BYTES,
                     data=text.encode(), pages=SAMPLE_PAGES, text=text, analysis=analyze(text, SAMPLE_PAGES, SAMPLE_NAME)))
    token = accounts.start_session(s, user, client_of(request))
    s.commit()
    _set_session_cookie(response, token)


class AgeIn(BaseModel):
    days: int = Field(ge=0, le=365)


@router.post("/age", status_code=204)
def age(body: AgeIn, s: DbSession, user: CurrentUser) -> None:
    """The account as it would be after some days away: the search ran and the list was last opened
    that many days ago, the CV came a day before."""
    then = datetime.now(UTC) - timedelta(days=body.days)
    cv = cv_of(s, user.id)
    if cv is not None:
        cv.updated_at = then - timedelta(days=1)
    search = search_of(s, user.id)
    if search is not None:
        search.searched_at = search.last_viewed_at = then
    s.commit()


@router.post("/reset", status_code=204)
def reset(s: DbSession, user: CurrentUser) -> None:
    """The signed-in account as on its first day: no CV, no walk through the first run, no search,
    nothing marked, no applications. The account itself and its session stay, so the whole path
    can be walked again from the start; the sign-in counters go back to nothing with it."""
    for own in (Application, UserOffer, Search, Flow, CvDocument):
        s.execute(delete(own).where(own.user_id == user.id))
    s.execute(delete(RateLimit))
    s.commit()
