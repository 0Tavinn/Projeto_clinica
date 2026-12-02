from concurrent.futures import ThreadPoolExecutor

import pytest

from app.security.rate_limit import (
    InMemoryRateLimiter,
    RateLimitExceededError,
    parse_rate_limit,
)


def test_rate_limiter_allows_up_to_max_requests():
    limiter = InMemoryRateLimiter(max_requests=3, window_seconds=60)
    for _ in range(3):
        limiter.check("key-a")  # não deve levantar


def test_rate_limiter_blocks_after_max_requests():
    limiter = InMemoryRateLimiter(max_requests=3, window_seconds=60)
    for _ in range(3):
        limiter.check("key-a")
    with pytest.raises(RateLimitExceededError):
        limiter.check("key-a")


def test_rate_limiter_keys_are_independent():
    limiter = InMemoryRateLimiter(max_requests=1, window_seconds=60)
    limiter.check("key-a")
    limiter.check("key-b")  # chave diferente, não deve ser bloqueada


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("5/minute", (5, 60)),
        ("2/seconds", (2, 1)),
        ("3/hour", (3, 3600)),
        ("1/day", (1, 86400)),
    ],
)
def test_parse_rate_limit(value, expected):
    assert parse_rate_limit(value) == expected


@pytest.mark.parametrize("value", ["", "0/minute", "five/minute", "5/month"])
def test_parse_rate_limit_rejects_invalid_values(value):
    with pytest.raises(ValueError):
        parse_rate_limit(value)


def test_rate_limiter_enforces_limit_across_threads():
    limiter = InMemoryRateLimiter(max_requests=5, window_seconds=60)

    def attempt(_):
        try:
            limiter.check("shared-key")
        except RateLimitExceededError:
            return False
        return True

    with ThreadPoolExecutor(max_workers=12) as executor:
        accepted = list(executor.map(attempt, range(40)))

    assert sum(accepted) == 5


def test_rate_limiter_removes_expired_client_keys(monkeypatch):
    now = [0.0]
    monkeypatch.setattr("app.security.rate_limit.time.monotonic", lambda: now[0])
    limiter = InMemoryRateLimiter(max_requests=1, window_seconds=1)
    limiter.check("expired-client")

    now[0] = 2.0
    limiter.check("new-client")

    assert set(limiter._hits) == {"new-client"}
