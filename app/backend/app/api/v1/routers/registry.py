"""Feature registry, resources, dependency edges, fallbacks and graph export."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.database.base import get_session
from app.repositories import registry as repo
from app.schemas.registry import (
    CostIn,
    EdgeIn,
    EdgeOut,
    FallbackIn,
    FallbackOut,
    FeatureIn,
    FeatureOut,
    FeatureSetupIn,
    FeatureSetupOut,
    GraphOut,
    HealthUpdate,
    ResourceIn,
    ResourceOut,
)
from app.security.rbac import Permission
from app.services import audit, catalog, feature_import
from app.services import registry as svc

router = APIRouter(prefix="/workspaces/{workspace}", tags=["registry"])
READ = Depends(require(Permission.READ))
WRITE = Depends(require(Permission.REGISTRY_WRITE))
COST = Depends(require(Permission.COST_WRITE))


@router.get("/features", response_model=list[FeatureOut])
def list_features(p: Principal = READ, session: Session = Depends(get_session),
                  limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    return repo.list_features(session, p.ws, limit, offset)


@router.post("/features", response_model=FeatureOut, status_code=201)
def create_feature(body: FeatureIn, p: Principal = WRITE, session: Session = Depends(get_session)):
    return svc.create_feature(session, p.ws, body, p.actor)


@router.post("/features/setup", response_model=FeatureSetupOut, status_code=201)
def setup_feature(body: FeatureSetupIn, p: Principal = WRITE,
                  session: Session = Depends(get_session)):
    """Feature, its dependencies and its backups in one transaction: all saved or none."""
    feature, deps, backups = svc.setup_feature(session, p.ws, body, p.actor)
    return FeatureSetupOut(feature=FeatureOut.model_validate(feature), dependencies=deps,
                           backups=backups)


@router.get("/features/{key}", response_model=FeatureOut)
def get_feature(key: str, p: Principal = READ, session: Session = Depends(get_session)):
    return repo.feature_by_key(session, p.ws, key)


@router.get("/features/{key}/fallbacks", response_model=list[FallbackOut])
def feature_fallbacks(key: str, p: Principal = READ, session: Session = Depends(get_session)):
    feature = repo.feature_by_key(session, p.ws, key)
    return repo.fallbacks_for_features(session, p.ws, [feature.id])


@router.get("/resources", response_model=list[ResourceOut])
def list_resources(p: Principal = READ, session: Session = Depends(get_session),
                   limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    return repo.list_resources(session, p.ws, limit, offset)


class CatalogAdd(BaseModel):
    vendors: list[str] = Field(min_length=1, max_length=100)
    criticality: Literal["critical", "high", "medium", "low"] = "high"


class BulkImport(BaseModel):
    rows: list[dict] = Field(min_length=1, max_length=200)


@router.get("/catalog")
def vendor_catalog(p: Principal = READ, session: Session = Depends(get_session)) -> list[dict]:
    """Vendors the outage radar already watches; adding one turns on the status watch for it."""
    return catalog.listing(session, p.ws)


@router.post("/catalog", status_code=201)
def add_from_catalog(body: CatalogAdd, p: Principal = WRITE,
                     session: Session = Depends(get_session)) -> dict:
    return {"created": catalog.add(session, p.ws, p.actor, body.vendors, body.criticality)}


@router.post("/resources/import", status_code=201)
def import_resources(body: BulkImport, p: Principal = WRITE,
                     session: Session = Depends(get_session)) -> dict:
    """Bulk create services from pasted CSV or JSON rows; each one is audited."""
    return catalog.bulk(session, p.ws, p.actor, body.rows)


@router.post("/resources", response_model=ResourceOut, status_code=201)
def create_resource(body: ResourceIn, p: Principal = WRITE,
                    session: Session = Depends(get_session)):
    return svc.create_resource(session, p.ws, body, p.actor)


@router.put("/resources/{key}/health", response_model=ResourceOut)
def set_health(key: str, body: HealthUpdate,
               p: Principal = Depends(require(Permission.INCIDENT_MANAGE)),
               session: Session = Depends(get_session)):
    return svc.set_resource_health(session, p.ws, key, body, p.actor)


@router.post("/dependencies", response_model=EdgeOut, status_code=201)
def create_edge(body: EdgeIn, p: Principal = WRITE, session: Session = Depends(get_session)):
    return svc.create_edge(session, p.ws, body, p.actor)


@router.get("/fallbacks", response_model=list[FallbackOut])
def list_fallbacks(p: Principal = READ, session: Session = Depends(get_session)):
    features = repo.all_features(session, p.ws)
    return repo.fallbacks_for_features(session, p.ws, [f.id for f in features])


@router.post("/fallbacks", response_model=FallbackOut, status_code=201)
def create_fallback(body: FallbackIn, p: Principal = WRITE,
                    session: Session = Depends(get_session)):
    return svc.create_fallback(session, p.ws, body, p.actor)


@router.get("/graph", response_model=GraphOut)
def graph(p: Principal = READ, session: Session = Depends(get_session)):
    return svc.export_graph(session, p.ws)


class FeatureImport(BaseModel):
    rows: list[dict] = Field(min_length=1, max_length=200)


class CatalogFile(BaseModel):
    yaml: str = Field(min_length=1, max_length=200_000)


@router.post("/features/import", status_code=201)
def import_features(body: FeatureImport, p: Principal = WRITE,
                    session: Session = Depends(get_session)) -> dict:
    """Features from Flagsmith flags, a catalog or a spreadsheet; each one audited."""
    return feature_import.import_features(session, p.ws, p.actor, body.rows)


@router.post("/import/backstage/preview")
def preview_backstage(body: CatalogFile, p: Principal = WRITE) -> dict:
    """What a Backstage catalog-info.yaml would create. Nothing is saved."""
    return feature_import.parse_backstage(body.yaml)


@router.post("/import/backstage", status_code=201)
def import_backstage(body: CatalogFile, p: Principal = WRITE,
                     session: Session = Depends(get_session)) -> dict:
    """Services (Resource, API) first, then features (Component) with their dependsOn."""
    parsed = feature_import.parse_backstage(body.yaml)
    services = feature_import.import_services(session, p.ws, p.actor, parsed["services"])
    out = (feature_import.import_features(session, p.ws, p.actor, parsed["features"])
           if parsed["features"] else {"created": [], "skipped": [], "unmapped": []})
    return {**out, "services": services, "ignored": parsed["ignored"]}


def _set_cost(session: Session, p: Principal, obj, field: str, amount: int | None) -> None:
    before = getattr(obj, field)
    setattr(obj, field, amount)
    audit.record(session, workspace_id=p.ws, actor=p.actor, action=f"{obj.__tablename__[:-1]}.cost",
                 target_type=obj.__tablename__[:-1], target_id=obj.id,
                 details={"key": obj.key, field: amount, "before": before})
    session.commit()


@router.put("/resources/{key}/cost", response_model=ResourceOut)
def set_resource_cost(key: str, body: CostIn, p: Principal = COST,
                      session: Session = Depends(get_session)):
    """What this service costs a month (vendor bill or run cost), entered by the team."""
    r = repo.resource_by_key(session, p.ws, key)
    _set_cost(session, p, r, "monthly_cost", body.amount)
    return r


@router.put("/features/{key}/cost", response_model=FeatureOut)
def set_feature_cost(key: str, body: CostIn, p: Principal = COST,
                     session: Session = Depends(get_session)):
    """What one hour of this feature being down costs the business, entered by the team."""
    f = repo.feature_by_key(session, p.ws, key)
    _set_cost(session, p, f, "hour_cost", body.amount)
    return f
