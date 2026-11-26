from functools import lru_cache

from app.core.config import get_settings
from app.integrations.flagsmith.client import FlagsmithClient


@lru_cache
def get_flagsmith_client() -> FlagsmithClient:
    settings = get_settings()
    key = settings.flagsmith_api_key.get_secret_value() if settings.flagsmith_api_key else None
    return FlagsmithClient(settings.flagsmith_api_url, key, settings.http_timeout_seconds)
