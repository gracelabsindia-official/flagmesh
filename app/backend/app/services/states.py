"""Feature-state targets and comparison shared by proposal and execution."""

from typing import Any

from app.domain.enums import FallbackType


def target_for(action_type: str, target_value: Any, prior: dict[str, Any]) -> dict[str, Any]:
    """Compute the target state for a fallback action given the observed prior state."""
    if action_type == FallbackType.DISABLE:
        return {"enabled": False, "value": prior.get("value"), "set_value": False}
    if action_type == FallbackType.ENABLE:
        return {"enabled": True, "value": prior.get("value"), "set_value": False}
    return {"enabled": True, "value": target_value, "set_value": True}


def restore_target(prior: dict[str, Any], mitigation_target: dict[str, Any]) -> dict[str, Any]:
    """Recovery target: the exact prior state, writing the value only if mitigation changed it."""
    return {
        "enabled": prior.get("enabled"),
        "value": prior.get("value"),
        "set_value": bool(mitigation_target.get("set_value")),
    }


def _norm(value: Any) -> Any:
    # Flagsmith may return numeric/boolean values as their native type or as strings.
    if isinstance(value, bool):
        return str(value).lower()
    return None if value is None else str(value)


def matches(observed: dict[str, Any], target: dict[str, Any]) -> bool:
    if bool(observed.get("enabled")) != bool(target.get("enabled")):
        return False
    if target.get("set_value"):
        return _norm(observed.get("value")) == _norm(target.get("value"))
    return True


def same_state(a: dict[str, Any], b: dict[str, Any]) -> bool:
    return bool(a.get("enabled")) == bool(b.get("enabled")) and _norm(a.get("value")) == _norm(
        b.get("value")
    )
