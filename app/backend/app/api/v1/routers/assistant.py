"""In-app assistant: provider settings (admins) and questions about the current page (members)."""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.v1.dependencies.auth import Principal, require
from app.core.config import Settings, get_settings
from app.database.base import get_session
from app.security.rbac import Permission, has_permission
from app.services import assistant, audit

router = APIRouter(tags=["assistant"])
READ = Depends(require(Permission.READ))
ADMIN = Depends(require(Permission.WORKSPACE_ADMIN))


class ConfigIn(BaseModel):
    provider: str = Field(pattern=r"^(anthropic|openai_compatible)$")
    model: str = Field(default="", max_length=120)
    base_url: str | None = Field(default=None, max_length=500)
    # Write-only. Omit to keep the stored key.
    api_key: str | None = Field(default=None, min_length=8, max_length=500)


class Turn(BaseModel):
    role: str = Field(pattern=r"^(user|assistant)$")
    content: str = Field(max_length=4000)


class AskIn(BaseModel):
    page: str = Field(pattern=r"^[a-z0-9-]{1,40}$")
    page_context: str = Field(max_length=6000)
    question: str = Field(min_length=1, max_length=2000)
    history: list[Turn] = Field(default_factory=list, max_length=20)


def _view(cfg, p: Principal) -> dict:
    admin = has_permission(p.role, Permission.WORKSPACE_ADMIN)
    if cfg is None:
        return {"configured": False, "can_manage": admin,
                "default_models": assistant.DEFAULT_MODELS}
    out = {"configured": True, "can_manage": admin, "provider": cfg.provider, "model": cfg.model,
           "default_models": assistant.DEFAULT_MODELS}
    if admin:
        out |= {"base_url": cfg.base_url, "key_hint": cfg.key_hint,
                "updated_at": cfg.updated_at.isoformat()}
    return out


@router.get("/workspaces/{workspace}/assistant")
def get_config(p: Principal = READ, session: Session = Depends(get_session)):
    return _view(assistant.get_config(session, p.ws), p)


@router.put("/workspaces/{workspace}/assistant")
def put_config(body: ConfigIn, p: Principal = ADMIN, session: Session = Depends(get_session),
               s: Settings = Depends(get_settings)):
    cfg = assistant.save_config(session, s, p.ws, p.user.id, body.provider, body.model.strip(),
                                (body.base_url or "").strip() or None, body.api_key)
    audit.record(session, workspace_id=p.ws, actor=p.actor, action="assistant.configured",
                 target_type="assistant", target_id=cfg.id,
                 details={"provider": cfg.provider, "model": cfg.model,
                          "key_changed": bool(body.api_key)})
    session.commit()
    return _view(cfg, p)


@router.delete("/workspaces/{workspace}/assistant", status_code=204)
def delete_config(p: Principal = ADMIN, session: Session = Depends(get_session)):
    cfg = assistant.get_config(session, p.ws)
    if cfg is not None:
        session.delete(cfg)
        audit.record(session, workspace_id=p.ws, actor=p.actor, action="assistant.removed",
                     target_type="assistant", target_id=cfg.id, details={})
        session.commit()


@router.post("/workspaces/{workspace}/assistant/ask")
def ask(body: AskIn, p: Principal = READ, session: Session = Depends(get_session),
        s: Settings = Depends(get_settings)):
    # Questions are not stored or audited: they may contain anything the user typed.
    answer = assistant.ask(session, s, p.ws, body.page, body.page_context, body.question,
                           [t.model_dump() for t in body.history])
    return {"answer": answer}


@router.post("/workspaces/{workspace}/assistant/test")
def test(p: Principal = ADMIN, session: Session = Depends(get_session),
         s: Settings = Depends(get_settings)):
    answer = assistant.ask(session, s, p.ws, "settings", "Connection test.",
                           "Reply with the single word OK.", [])
    return {"ok": True, "reply": answer[:200]}
