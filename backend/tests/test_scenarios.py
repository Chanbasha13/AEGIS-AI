import json

import pytest

from aegis.planner import matches, similarity
from aegis.scenarios import SCENARIOS, sample
from aegis.simulation import detect


def test_catalog():
    assert set(SCENARIOS) == {
        "database", "cpu", "memory", "disk", "gateway",
        "network", "crash", "deployment", "payment", "hospital",
    }
    positions = set()
    for scenario in SCENARIOS.values():
        assert scenario["service"] and scenario["dependencies"]
        ids = [o["id"] for o in scenario["options"]]
        assert len(ids) == len(set(ids)) == 3
        positions.add(ids.index(scenario["solution"]))
        for o in scenario["options"]:
            assert o["label"] and o["diagnostic"] and o["cause"] and o["indicators"]
    assert positions == {0, 1, 2}


@pytest.mark.parametrize("key", SCENARIOS)
def test_observations_are_reproducible_abnormal_and_blind(key):
    scenario = SCENARIOS[key]
    first = sample(key, 0)
    assert sample(key, 0) == first
    assert set(first) == {"logs", "symptoms", "metrics"}
    for seed in range(1, 41):
        observation = sample(key, seed)
        assert scenario["solution"] not in json.dumps(observation)
        assert all(option["cause"] not in json.dumps(observation) for option in scenario["options"])
        metrics = observation["metrics"]
        assert detect(metrics)
        assert all(0 <= metrics[k] <= 100 for k in ("cpu", "memory", "disk", "error_rate"))
        assert metrics["network"] > 0 and metrics["latency"] > 0
        assert any(matches(observation, option) for option in scenario["options"])
        score, common, differences = similarity({**scenario, **first}, {**scenario, **observation})
        assert score >= 0.5 and common and differences
    assert all(first[field] != sample(key, 42)[field] for field in first)


def test_monitor_can_observe_each_severity():
    assert {detect(sample(key, 1)["metrics"]) for key in SCENARIOS} == {"P1", "P2", "P3"}
