import threading
import time
from collections import defaultdict, deque
from fastapi import HTTPException, Request, status


_LOCK = threading.Lock()
_BUCKETS: dict[str, deque[float]] = defaultdict(deque)


def get_client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if getattr(request, "client", None) else "unknown"


def enforce_rate_limit(
    request: Request,
    bucket_name: str,
    max_requests: int = 30,
    window_seconds: int = 60,
) -> None:
    """Sliding-window per-IP rate limiter raising HTTP 429 on abuse."""
    ip = get_client_ip(request)
    key = f"{bucket_name}:{ip}"
    now = time.monotonic()
    cutoff = now - window_seconds

    with _LOCK:
        q = _BUCKETS[key]
        while q and q[0] < cutoff:
            q.popleft()
        if len(q) >= max_requests:
            retry_after = max(1, int(window_seconds - (now - q[0])))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please wait a moment and try again.",
                headers={"Retry-After": str(retry_after)},
            )
        q.append(now)
