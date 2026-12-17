import asyncio
from unittest.mock import AsyncMock

import pytest

from aegis.config import Settings
from aegis.memory import now, remember
from aegis.providers import ProviderError
from aegis.store import Store


def test_retry_unconfirmed_retention(tmp_path):
    settings = Settings(hindsight="test", cloud=True)
    remote = AsyncMock()
    store = Store(tmp_path / "memory.db", settings.bank)
    case = dict(id="A", created=now(), verified=False, confirmed_cause="pool", timeline=[])
    with pytest.raises(ValueError):
        asyncio.run(remember(case, store, settings, remote))
    remote.retain.assert_not_awaited()
    case["verified"] = True
    remote.retain.side_effect = ProviderError("Timeout")
    asyncio.run(remember(case, store, settings, remote))
    saved = store.get("A")
    assert saved["retention"] == "Unconfirmed"
    remote.retain.side_effect = None
    updated = asyncio.run(remember(saved, store, settings, remote))
    assert updated["retention"] == "Retained"
    asyncio.run(remember(updated, store, settings, remote))
    assert remote.retain.await_count == 2
    assert len(store.verified()) == 1
