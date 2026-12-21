"""Runs each paid operation once, however often it is requested.

Every AI endpoint first checks for a saved result and returns it without calling the model. That alone
doesn't cover a request that arrives while the first one is still running, for example after a double
click or with the page open twice, so identical requests also share one run: the first does the work and
the others wait for its result, or its error.
"""

from __future__ import annotations

import threading
from collections.abc import Callable, Hashable
from concurrent.futures import Future
from typing import TypeVar

T = TypeVar("T")

_lock = threading.Lock()
_running: dict[Hashable, Future] = {}


def run_once(operation: Hashable, work: Callable[[], T]) -> T:
    """Run work, unless the same operation is already running; then return that run's result instead."""
    with _lock:
        future = _running.get(operation)
        owner = future is None
        if owner:
            future = _running[operation] = Future()
    if not owner:
        return future.result()
    try:
        result = work()
    except BaseException as exc:
        future.set_exception(exc)
        raise
    else:
        future.set_result(result)
        return result
    finally:
        # A request after this finds the saved result instead.
        with _lock:
            del _running[operation]
