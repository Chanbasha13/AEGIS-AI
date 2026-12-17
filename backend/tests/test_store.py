from concurrent.futures import ThreadPoolExecutor

import pytest

from aegis.store import Conflict, Store


def incident(id="A", created="2026-12-15T10:00:00Z", verified=False):
    return {"id": id, "created": created, "verified": verified, "attempts": []}


@pytest.fixture
def store(tmp_path):
    db = Store(tmp_path / "state" / "incidents.sqlite", "demo")
    yield db
    db.dispose()


def test_persistence_and_sorted_verified_records(tmp_path):
    path = tmp_path / "demo.sqlite"
    db = Store(path, "demo")
    older = db.save(incident("old", "2026-12-15T14:00:00+05:30", verified=True))
    current = db.save(incident())
    current["attempts"].append({"name": "restart", "outcome": "failed"})
    assert db.get("A")["attempts"] == []
    revised = db.save(current)
    assert revised["version"] == 2
    db.dispose()

    restarted = Store(path, "demo")
    try:
        assert restarted.all() == [revised, older]
        assert restarted.verified() == [older]
        verified = restarted.save({**revised, "verified": True})
        assert restarted.verified() == [verified, older]
    finally:
        restarted.dispose()


def test_no_overwrite_or_resurrection(store):
    first = store.save(incident())
    assert first["version"] == 1
    with pytest.raises(Conflict):
        store.save(incident())
    second = store.save({**first, "verified": True})
    with pytest.raises(Conflict):
        store.save(first)
    assert store.get("A") == second
    assert store.clear() == 1
    with pytest.raises(Conflict):
        store.save(second)
    assert store.all() == []


def test_scoped_reads_writes_and_reset(tmp_path):
    path = tmp_path / "demo.sqlite"
    a, b = Store(path, "a"), Store(path, "b")
    try:
        a_record = a.save(incident(verified=True))
        with pytest.raises(KeyError):
            b.get("A")
        with pytest.raises(Conflict):
            b.save(a_record)
        assert b.verified() == []
        b_record = b.save(incident())
        assert b.get("A") == b_record
        assert a.verified() == [a_record]
        assert b.clear() == 1
        assert b.clear() == 0
        assert a.all() == [a_record]
    finally:
        a.dispose()
        b.dispose()


def test_only_one_concurrent_decision_wins(store):
    saved = store.save(incident())

    def decide(action):
        try:
            return store.save({**saved, "action": action})
        except Conflict:
            return None

    with ThreadPoolExecutor(max_workers=2) as workers:
        results = list(workers.map(decide, ["approve", "reject"]))
    assert results.count(None) == 1
    assert store.get("A") in results


@pytest.mark.parametrize("invalid", [1, "false", None])
def test_only_explicit_booleans_are_valid(store, invalid):
    with pytest.raises(ValueError):
        store.save(incident(verified=invalid))
    assert store.verified() == []
