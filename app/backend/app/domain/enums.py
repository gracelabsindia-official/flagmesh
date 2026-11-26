"""Domain vocabulary shared by models, schemas and services."""

from enum import StrEnum


class Role(StrEnum):
    """Four roles. Older role names still parse, as the role they became."""

    ADMIN = "admin"            # everything, including workspace settings and members
    COMMANDER = "commander"    # incident commander: opens and runs incidents, approves backups
    ENGINEER = "engineer"      # maps features to services, opens incidents, proposes backups
    LEADERSHIP = "leadership"  # business view: reads everything, raises requests

    @classmethod
    def _missing_(cls, value: object) -> "Role | None":
        return cls.__members__.get(LEGACY_ROLES.get(str(value), "").upper())


# Older role names and the role each one became (migrations 0007 and 0010 rewrote stored rows).
LEGACY_ROLES: dict[str, str] = {
    "owner": "admin", "platform_admin": "admin",
    "incident_commander": "commander", "release_manager": "commander", "responder": "commander",
    "developer": "engineer", "data_owner": "engineer",
    "observer": "leadership", "viewer": "leadership",
}


class ResourceKind(StrEnum):
    SERVICE = "service"
    VENDOR_API = "vendor_api"
    AI_PROVIDER = "ai_provider"
    DATA_PIPELINE = "data_pipeline"
    DATASET = "dataset"
    DATABASE = "database"
    CLOUD_SERVICE = "cloud_service"
    IDENTITY_PROVIDER = "identity_provider"
    INFRASTRUCTURE = "infrastructure"
    THIRD_PARTY_SCRIPT = "third_party_script"


class Health(StrEnum):
    # UNKNOWN is a first-class state and must never be treated as HEALTHY.
    UNKNOWN = "unknown"
    HEALTHY = "healthy"
    DEGRADED = "degraded"
    UNAVAILABLE = "unavailable"
    COMPROMISED = "compromised"


class Criticality(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class SourceKind(StrEnum):
    FEATURE = "feature"
    RESOURCE = "resource"


class Provenance(StrEnum):
    DECLARED = "declared"
    INTEGRATION = "integration"


class Confidence(StrEnum):
    # Ordered weakest -> strongest; see CONFIDENCE_RANK.
    INFERRED = "inferred"
    DECLARED = "declared"
    VERIFIED = "verified"


CONFIDENCE_RANK = {Confidence.INFERRED: 0, Confidence.DECLARED: 1, Confidence.VERIFIED: 2}


class FallbackType(StrEnum):
    DISABLE = "disable"
    ENABLE = "enable"
    SET_VALUE = "set_value"


class IncidentState(StrEnum):
    ALERT = "alert"
    SUSPECTED = "suspected"
    CONFIRMED = "confirmed"
    RESOLVED = "resolved"
    CLOSED = "closed"


class IncidentCategory(StrEnum):
    UNKNOWN = "unknown"
    AVAILABILITY = "availability"
    SECURITY = "security"
    MISCONFIGURATION = "misconfiguration"
    DATA_QUALITY = "data_quality"


class Severity(StrEnum):
    INFO = "info"
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class SignalStatus(StrEnum):
    FIRING = "firing"
    RESOLVED = "resolved"


class RequestKind(StrEnum):
    MITIGATION = "mitigation"
    RECOVERY = "recovery"


class RequestStatus(StrEnum):
    PROPOSED = "proposed"
    APPROVED = "approved"
    REJECTED = "rejected"
    QUEUED = "queued"
    EXECUTING = "executing"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    CANCELLED = "cancelled"
    DRY_RUN_COMPLETE = "dry_run_complete"


class ItemResult(StrEnum):
    PENDING = "pending"
    APPLIED = "applied"
    VERIFIED = "verified"
    FAILED = "failed"
    SKIPPED = "skipped"


class Decision(StrEnum):
    APPROVE = "approve"
    REJECT = "reject"


class JobStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    DEAD = "dead"
    CANCELLED = "cancelled"


ALLOWED_TRANSITIONS: dict[IncidentState, set[IncidentState]] = {
    IncidentState.ALERT: {IncidentState.SUSPECTED, IncidentState.CONFIRMED, IncidentState.CLOSED},
    IncidentState.SUSPECTED: {IncidentState.CONFIRMED, IncidentState.CLOSED},
    IncidentState.CONFIRMED: {IncidentState.RESOLVED},
    IncidentState.RESOLVED: {IncidentState.CONFIRMED, IncidentState.CLOSED},
    IncidentState.CLOSED: set(),
}
