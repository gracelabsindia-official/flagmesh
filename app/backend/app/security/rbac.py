"""Role-based permissions. Enforced on the backend for every mutating route."""

from enum import StrEnum

from app.domain.enums import Role


class Permission(StrEnum):
    READ = "read"
    REGISTRY_WRITE = "registry.write"
    INCIDENT_DECLARE = "incident.declare"
    INCIDENT_MANAGE = "incident.manage"
    ACTION_PROPOSE = "action.propose"
    ACTION_APPROVE = "action.approve"
    WORKSPACE_ADMIN = "workspace.admin"
    REPORT_SHARE = "report.share"  # public report links, sending reports outside the app
    ALERT_CHANNEL = "alert.channel"  # alerts into shared Slack channels or Teams
    COST_WRITE = "cost.write"  # what a service costs a month, what an hour of a feature down costs
    BUDGET_DECIDE = "budget.decide"  # add or cut a service's monthly budget, answer budget requests


_ALL = set(Permission)

# Nobody approves their own change, whatever the role (services/actions.py).
ROLE_PERMISSIONS: dict[Role, set[Permission]] = {
    Role.ADMIN: _ALL,
    # Incident commander: declares and runs incidents, approves other people's backups.
    Role.COMMANDER: {
        Permission.READ,
        Permission.INCIDENT_DECLARE,
        Permission.INCIDENT_MANAGE,
        Permission.ACTION_PROPOSE,
        Permission.ACTION_APPROVE,
        Permission.REPORT_SHARE,
        Permission.ALERT_CHANNEL,
    },
    # Engineers raise incidents and propose backups, never approve them. They may also mark a new
    # alert suspected so they can propose (routers/incidents.py).
    Role.ENGINEER: {Permission.READ, Permission.REGISTRY_WRITE, Permission.INCIDENT_DECLARE,
                    Permission.ACTION_PROPOSE, Permission.COST_WRITE},
    # Leadership: the business view. Reads everything; raises requests (open to every role).
    # They share reports with the board and get alerts in a leadership channel. They own the
    # budget, so they set costs (engineers too: they know the vendor bills).
    # Budget decisions (add or cut what a service may spend) are theirs alone, with admins.
    Role.LEADERSHIP: {Permission.READ, Permission.REPORT_SHARE, Permission.ALERT_CHANNEL,
                      Permission.COST_WRITE, Permission.BUDGET_DECIDE},
}


# Plain words for error messages: "Your role (Leadership) can't approve backups."
_PHRASES: dict[Permission, str] = {
    Permission.READ: "open this workspace",
    Permission.REGISTRY_WRITE: "change features and services",
    Permission.INCIDENT_DECLARE: "open incidents",
    Permission.INCIDENT_MANAGE: "run incidents",
    Permission.ACTION_PROPOSE: "propose backups",
    Permission.ACTION_APPROVE: "approve backups",
    Permission.WORKSPACE_ADMIN: "change workspace settings or members",
    Permission.REPORT_SHARE: "share reports outside FlagMesh",
    Permission.ALERT_CHANNEL: "send alerts to a shared channel",
    Permission.COST_WRITE: "set costs",
    Permission.BUDGET_DECIDE: "decide budgets",
}


def permission_phrase(permission: Permission) -> str:
    return _PHRASES.get(permission, "do this")


def has_permission(role: str, permission: Permission) -> bool:
    try:
        return permission in ROLE_PERMISSIONS[Role(role)]
    except ValueError:
        return False


def permissions_for(role: str) -> list[str]:
    try:
        return sorted(p.value for p in ROLE_PERMISSIONS[Role(role)])
    except ValueError:
        return []


# Report templates each role generates. Leadership gets the business ones, engineers the
# technical ones; commanders and admins all of them. Everyone with READ can open any report.
REPORT_TEMPLATES: dict[Role, frozenset[str]] = {
    Role.ADMIN: frozenset({"exec_brief", "post_incident", "monthly", "vendor_risk"}),
    Role.COMMANDER: frozenset({"exec_brief", "post_incident", "monthly", "vendor_risk"}),
    Role.LEADERSHIP: frozenset({"exec_brief", "monthly", "vendor_risk"}),
    Role.ENGINEER: frozenset({"post_incident", "vendor_risk"}),
}

# Alert events that need a permission: you only hear about work you can act on.
ALERT_EVENT_NEEDS: dict[str, Permission] = {
    "approval_needed": Permission.ACTION_APPROVE,
    "backup_failed": Permission.ACTION_PROPOSE,
}


def report_templates_for(role: str) -> frozenset[str]:
    try:
        return REPORT_TEMPLATES[Role(role)]
    except ValueError:
        return frozenset()


def alert_event_allowed(role: str, event: str) -> bool:
    need = ALERT_EVENT_NEEDS.get(event)
    return need is None or has_permission(role, need)
