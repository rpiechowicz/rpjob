"""Sending e-mail. Locally ("console") a message goes to the API's log, codes and all; in
production through Resend's API ("resend"), from a domain verified there. Plain text only: how
rpjob's mails look is not designed yet."""

import logging

import httpx

from rpjob.config import get_settings

log = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"


def send(to: str, subject: str, text: str) -> bool:
    """Send one e-mail. False when it could not go (logged): a sign-in answers the same either
    way, and a notice that did not go must not stop anything."""
    settings = get_settings()
    if settings.mail_backend == "console":
        if settings.production:
            # Never a code in a production log
            log.error("no e-mail provider set: the e-mail to %s was not sent", to)
            return False
        log.warning("e-mail to %s\nSubject: %s\n\n%s", to, subject, text)
        return True
    key = settings.resend_api_key
    if key is None:
        log.error("MAIL_BACKEND=resend without RESEND_API_KEY: the e-mail to %s was not sent", to)
        return False
    try:
        response = httpx.post(
            RESEND_URL,
            headers={"Authorization": f"Bearer {key.get_secret_value()}"},
            json={"from": settings.mail_from, "to": [to], "subject": subject, "text": text},
            timeout=15,
        )
        response.raise_for_status()
    except httpx.HTTPError as exc:
        # The error alone (status and address of Resend), never the message that was to go
        log.error("the e-mail to %s was not sent: %s", to, exc)
        return False
    return True
