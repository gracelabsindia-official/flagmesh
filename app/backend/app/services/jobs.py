"""Durable PostgreSQL-backed job queue.

Claiming uses `FOR UPDATE SKIP LOCKED` on PostgreSQL so multiple workers can run safely.
Failures retry with exponential backoff; after max_attempts a job becomes DEAD (dead letter)
and its handler's `on_dead` hook runs so the owning workflow can record the failure.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.errors import Conflict, NotFound
from app.core.observability import correlation_id_var
from app.database.models import Job
from app.domain.enums import JobStatus

log = logging.getLogger("flagmesh.jobs")
MAX_BACKOFF_SECONDS = 300


class RetryableError(Exception):
    """Raise from a handler to request a retry with backoff."""


@dataclass(frozen=True)
class Handler:
    run: Callable[[Session, dict[str, Any]], None]
    on_dead: Callable[[Session, dict[str, Any], str], None] | None = None


def enqueue(
    session: Session, kind: str, payload: dict[str, Any], idempotency_key: str | None = None,
    max_attempts: int = 5,
) -> Job:
    """Add a job in the caller's transaction. Duplicate idempotency keys are rejected."""
    if idempotency_key:
        existing = session.scalar(select(Job).where(Job.idempotency_key == idempotency_key))
        if existing:
            return existing
    job = Job(kind=kind, payload=payload, idempotency_key=idempotency_key,
              max_attempts=max_attempts, correlation_id=correlation_id_var.get())
    session.add(job)
    try:
        session.flush()
    except IntegrityError as exc:
        raise Conflict("Job already enqueued") from exc
    return job


def cancel(session: Session, job_id: str) -> Job:
    job = session.get(Job, job_id)
    if job is None:
        raise NotFound("Job not found")
    if job.status != JobStatus.QUEUED:
        raise Conflict(f"Only queued jobs can be cancelled (status: {job.status})")
    job.status = JobStatus.CANCELLED
    session.commit()
    return job


def _claim(session: Session) -> Job | None:
    stmt = (
        select(Job)
        .where(Job.status == JobStatus.QUEUED, Job.run_after <= utcnow())
        .order_by(Job.run_after)
        .limit(1)
    )
    if session.get_bind().dialect.name == "postgresql":
        stmt = stmt.with_for_update(skip_locked=True)
    job = session.scalars(stmt).first()
    if job is None:
        return None
    job.status = JobStatus.RUNNING
    job.locked_at = utcnow()
    job.attempts += 1
    session.commit()
    return job


def run_once(session: Session, handlers: dict[str, Handler]) -> Job | None:
    """Claim and run a single job. Returns the job, or None if nothing was ready."""
    job = _claim(session)
    if job is None:
        return None
    token = correlation_id_var.set(job.correlation_id)
    handler = handlers.get(job.kind)
    try:
        if handler is None:
            raise RuntimeError(f"No handler for job kind '{job.kind}'")
        handler.run(session, job.payload)
        job.status = JobStatus.SUCCEEDED
        job.last_error = None
        session.commit()
    except Exception as exc:  # noqa: BLE001 - every failure must be recorded on the job
        session.rollback()
        job = session.get(Job, job.id)
        job.last_error = f"{exc.__class__.__name__}: {exc}"[:2000]
        retryable = isinstance(exc, RetryableError) and job.attempts < job.max_attempts
        if retryable:
            delay = min(2 ** job.attempts, MAX_BACKOFF_SECONDS)
            job.status = JobStatus.QUEUED
            job.run_after = utcnow() + timedelta(seconds=delay)
        else:
            job.status = JobStatus.DEAD
            log.error("job dead", extra={"job_id": job.id, "kind": job.kind})
            if handler and handler.on_dead:
                handler.on_dead(session, job.payload, job.last_error)
        session.commit()
    finally:
        correlation_id_var.reset(token)
    return job


def recover_stale(session: Session, older_than: timedelta = timedelta(minutes=10)) -> int:
    """Requeue RUNNING jobs whose worker died (lock older than threshold)."""
    cutoff = utcnow() - older_than
    stale = list(session.scalars(
        select(Job).where(Job.status == JobStatus.RUNNING, Job.locked_at < cutoff)
    ))
    for job in stale:
        job.status = JobStatus.QUEUED if job.attempts < job.max_attempts else JobStatus.DEAD
    session.commit()
    return len(stale)
