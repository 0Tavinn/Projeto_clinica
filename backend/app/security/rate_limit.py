"""
Rate limiting simples, em memória, para endpoints sensíveis (ex.: login).

LIMITAÇÃO CONHECIDA (documentada de propósito): este limiter guarda estado
no processo Python. Funciona corretamente com uma única instância/worker da
API. Em produção, com múltiplas réplicas, substitua por um backend
compartilhado (Redis, ex.: via slowapi + redis, ou um API Gateway com rate
limiting). Isolado em um módulo próprio exatamente para tornar essa troca
simples sem tocar nos routers.
"""
import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import Request

from app.common.exceptions import AppError
from app.core.config import get_settings


class RateLimitExceededError(AppError):
    default_message = "Muitas tentativas. Tente novamente em instantes."


class InMemoryRateLimiter:
    def __init__(self, max_requests: int, window_seconds: int):
        if max_requests < 1 or window_seconds < 1:
            raise ValueError("Rate limit and window must be positive integers.")
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()
        self._cleanup_interval = min(window_seconds, 60)
        self._next_cleanup = time.monotonic() + self._cleanup_interval

    def check(self, key: str) -> None:
        now = time.monotonic()
        window_start = now - self.window_seconds

        with self._lock:
            if now >= self._next_cleanup:
                for existing_key, existing_hits in list(self._hits.items()):
                    while existing_hits and existing_hits[0] < window_start:
                        existing_hits.popleft()
                    if not existing_hits:
                        del self._hits[existing_key]
                self._next_cleanup = now + self._cleanup_interval

            hits = self._hits[key]
            while hits and hits[0] < window_start:
                hits.popleft()

            if len(hits) >= self.max_requests:
                raise RateLimitExceededError()

            hits.append(now)


_RATE_LIMIT_WINDOWS = {
    "second": 1,
    "seconds": 1,
    "minute": 60,
    "minutes": 60,
    "hour": 3600,
    "hours": 3600,
    "day": 86400,
    "days": 86400,
}


def parse_rate_limit(value: str) -> tuple[int, int]:
    """Parse a rate such as ``5/minute`` into a count and window in seconds."""
    try:
        count_text, period = value.strip().lower().split("/", maxsplit=1)
        count = int(count_text)
        window_seconds = _RATE_LIMIT_WINDOWS[period]
    except (AttributeError, KeyError, ValueError) as error:
        raise ValueError(
            "LOGIN_RATE_LIMIT must use a positive count and second, minute, hour, or day."
        ) from error

    if count < 1:
        raise ValueError("LOGIN_RATE_LIMIT count must be positive.")
    return count, window_seconds


_limit, _window = parse_rate_limit(get_settings().LOGIN_RATE_LIMIT)
login_rate_limiter = InMemoryRateLimiter(max_requests=_limit, window_seconds=_window)
clinical_access_rate_limiter = InMemoryRateLimiter(
    max_requests=5, window_seconds=60
)


def enforce_login_rate_limit(request: Request) -> None:
    client_ip = request.client.host if request.client else "unknown"
    login_rate_limiter.check(f"login:{client_ip}")


def enforce_clinical_access_rate_limit(request: Request) -> None:
    client_ip = request.client.host if request.client else "unknown"
    clinical_access_rate_limiter.check(f"clinical-access:{client_ip}")
