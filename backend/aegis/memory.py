"""Write verified records locally first. Retrying cloud delivery uses the same document ID."""

from datetime import UTC, datetime

from .config import Settings
from .providers import ProviderError, Providers
from .store import Store


def now():
    return datetime.now(UTC).isoformat(timespec="milliseconds")


def event(record: dict, message: str):
    record["timeline"].append({"at": now(), "message": message})


async def remember(record: dict, store: Store, settings: Settings, providers: Providers) -> dict:
    if not record["verified"] or not record["confirmed_cause"]:
        raise ValueError("Only verified outcomes can be retained")
    if record.get("retention") == "Retained":
        return record
    cloud = settings.cloud and settings.hindsight.strip()
    if settings.strict and (not cloud or not settings.groq.strip()):
        event(record, "Hindsight retention unconfirmed. Strict cloud credentials are incomplete.")
        record["retention"] = "Unconfirmed"
        return store.save(record)
    record["retention"] = "Pending" if cloud else "Local only"
    record = store.save(record)
    if not cloud:
        return record
    try:
        await providers.retain(record)
    except ProviderError as error:
        event(record, f"Hindsight retention unconfirmed. {error}")
        record["retention"] = "Unconfirmed"
    else:
        event(record, "Hindsight acknowledged the verified incident.")
        record["retention"] = "Retained"
    return store.save(record)
