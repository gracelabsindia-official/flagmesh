"""Leadership numbers and live vendor status."""

from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.database.base import get_session
from app.database.models import Resource
from app.integrations import outage_feed, statuspage
from app.security.rbac import Permission
from app.services import audit, business, insights, status_watch

router = APIRouter(prefix="/workspaces/{workspace}/insights", tags=["insights"])
READ = Depends(require(Permission.READ))
ADMIN = Depends(require(Permission.WORKSPACE_ADMIN))


class HourCostIn(BaseModel):
    hour_cost: int | None = Field(default=None, ge=0, le=1_000_000_000)


@router.get("/business")
def business_view(
    days: int = 90, p: Principal = READ, session: Session = Depends(get_session)
) -> dict:
    """Leadership numbers: impact, money (estimate, if an hour cost is set), readiness."""
    return business.report(session, p.ws, days=max(7, min(days, 365)))


@router.get("/uptime")
def uptime(hours: int = 24, p: Principal = READ, session: Session = Depends(get_session)) -> dict:
    """Per-service health history for status-page style bars (unknown stays unknown)."""
    return business.uptime(session, p.ws, hours=max(1, min(hours, 168)))


@router.put("/hour-cost")
def set_hour_cost(
    body: HourCostIn, p: Principal = ADMIN, session: Session = Depends(get_session)
) -> dict:
    business.set_hour_cost(session, p.ws, body.hour_cost)
    audit.record(
        session,
        workspace_id=p.ws,
        actor=p.actor,
        action="workspace.hour_cost",
        target_type="workspace",
        target_id=p.ws,
        outcome="success",
        details={"hour_cost": body.hour_cost},
    )
    session.commit()
    return {"hour_cost": body.hour_cost}


@router.get("/benchmarks")
async def benchmarks(p: Principal = READ, session: Session = Depends(get_session)) -> dict:
    mine = insights.yours(session, p.ws)
    live = await run_in_threadpool(statuspage.resolution_benchmark)
    return {
        "yours": mine,
        "published": insights.PUBLISHED,
        "postmortems": insights.POSTMORTEMS,
        "vendors_live": live,
    }


@router.get("/vendor-status")
async def vendor_status(p: Principal = READ) -> dict:
    return {"vendors": await run_in_threadpool(statuspage.summaries)}


@router.get("/outage-feed")
async def outage_radar(p: Principal = READ, session: Session = Depends(get_session)) -> dict:
    """Live outages from public status pages, cloud providers, internet monitors and news.

    Items about a vendor this workspace registered as a service carry ``mine`` (its key).
    """
    feed = await run_in_threadpool(outage_feed.snapshot)
    resources = session.scalars(select(Resource).where(Resource.workspace_id == p.ws)).all()
    for item in feed["items"]:
        hit = status_watch.match_resource(item["vendor_id"], resources)
        item["mine"] = hit.key if hit else None
    return feed
