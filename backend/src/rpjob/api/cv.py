"""The CV: the upload (PDF or DOCX) and its reading by the rules.

The first CV goes on file at once. A newer one, uploaded in the CV tab, waits beside it (`pending`)
while the person looks at what it changes; it replaces the one on file only when they say so.
"""

import logging
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, UploadFile
from sqlalchemy import delete

from rpjob.api.deps import CurrentUser, DbSession, one_at_a_time
from rpjob.config import get_settings
from rpjob.models import CvDocument, Flow
from rpjob.services import reading
from rpjob.services.cv import read_cv
from rpjob.services.users import cv_of, result_of

router = APIRouter(prefix="/cv", tags=["cv"])
log = logging.getLogger(__name__)

MAX_BYTES = 5 * 1024 * 1024
TOO_BIG = "Plik jest większy niż 5 MB"
#: The longest request the API reads at all (main.py): a CV of the full size in its form wrapping
MAX_BODY = MAX_BYTES + 64 * 1024
KINDS = {".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
#: Less text than this and the file is a scan, or not a CV
MIN_CHARS = 120


def _read(file: UploadFile) -> dict[str, Any]:
    """The uploaded file read into a document's fields, or the reason it cannot be a CV (in the app's words)."""
    name = (file.filename or "cv").strip()[:255]
    ext = name[name.rfind("."):].lower() if "." in name else ""
    if ext not in KINDS:
        raise HTTPException(422, "Obsługujemy PDF i DOCX")
    data = file.file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, TOO_BIG)
    try:
        text, pages, analysis = read_cv(data, name)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None
    except Exception:
        log.exception("reading an uploaded CV (%s, %s bytes) failed", ext, len(data))
        raise HTTPException(422, "Nie mogę odczytać tego pliku. Zapisz CV jeszcze raz jako PDF albo DOCX.") from None
    if len(text.strip()) < MIN_CHARS:
        raise HTTPException(422, "W pliku prawie nie ma tekstu (to skan?). Potrzebujemy CV z zaznaczalnym tekstem.")
    return {"filename": name, "content_type": KINDS[ext], "size": len(data), "data": data,
            "pages": pages, "text": text, "analysis": analysis}


def _put(s, user_id: int, fields: dict[str, Any], *, pending: bool) -> CvDocument:
    cv = cv_of(s, user_id, pending=pending)
    if cv is None:
        cv = CvDocument(user_id=user_id, pending=pending)
        s.add(cv)
    for key, value in fields.items():
        setattr(cv, key, value)
    cv.updated_at = datetime.now(UTC)
    return cv


@router.post("")
def upload_cv(file: UploadFile, s: DbSession, user: CurrentUser, pending: bool = False) -> dict[str, Any]:
    # Not async: reading a CV takes seconds, and on the event loop every other request would wait for it
    fields = _read(file)
    one_at_a_time(s, user)
    if not pending:
        # A new start: what an earlier CV began (the ticked technologies, the requirements being walked
        # through) begins again with this one; a search already saved stays as it is
        cv = _put(s, user.id, fields, pending=False)
        s.execute(delete(CvDocument).where(CvDocument.user_id == user.id, CvDocument.pending))
        s.execute(delete(Flow).where(Flow.user_id == user.id))
        s.commit()
        return {"cv": reading.view(cv)}
    on_file = cv_of(s, user.id)
    if on_file is None:
        raise HTTPException(409, "Nie ma jeszcze CV, z którym można to porównać")
    cv = _put(s, user.id, fields, pending=True)
    s.commit()
    result = result_of(s, user.id, datetime.now(UTC), ZoneInfo(get_settings().timezone))
    return {"cv": reading.view(cv), "diff": reading.diff(on_file.analysis, cv.analysis, result.offers if result else [])}


@router.post("/accept")
def accept_cv(s: DbSession, user: CurrentUser) -> dict[str, Any]:
    """The newer CV is the one on file from now on."""
    one_at_a_time(s, user)
    newer = cv_of(s, user.id, pending=True)
    if newer is None:
        raise HTTPException(404, "Nie ma nowego CV do zapisania")
    s.execute(delete(CvDocument).where(CvDocument.user_id == user.id, CvDocument.pending.is_(False)))
    s.flush()
    newer.pending = False
    newer.updated_at = datetime.now(UTC)
    flow = s.get(Flow, user.id)
    if flow is not None:
        # A confirmed skill stays confirmed only if the newer CV still asks about it
        asked = {check["key"] for check in newer.analysis.get("checks", [])}
        flow.data = {**flow.data, "checks": {k: v for k, v in (flow.data.get("checks") or {}).items() if k in asked}}
    s.commit()
    return {"cv": reading.view(newer)}


@router.delete("/pending", status_code=204)
def drop_pending(s: DbSession, user: CurrentUser) -> None:
    """The person stays with the CV on file."""
    s.execute(delete(CvDocument).where(CvDocument.user_id == user.id, CvDocument.pending))
    s.commit()
