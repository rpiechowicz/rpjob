from fastapi import APIRouter

from rpjob.api import account, app, applications, auth, cv, offers, search, system

api_router = APIRouter()
api_router.include_router(system.router)
api_router.include_router(auth.router)
api_router.include_router(app.router)
api_router.include_router(cv.router)
api_router.include_router(search.router)
api_router.include_router(offers.router)
api_router.include_router(applications.router)
api_router.include_router(account.router)
