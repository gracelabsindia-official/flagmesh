"""FlagMesh background worker.

Runs from the backend package (installed in the same image):
    python -m worker            (with app/workers on PYTHONPATH)

Polls the Postgres job queue, executes approved action requests through Flagsmith, requeues
jobs abandoned by crashed workers, sends the alerts people subscribed to, runs the status watch
registered service opens an incident), and shuts down gracefully on SIGTERM/SIGINT after the
current job finishes.
"""

import logging
import signal
import threading
import time

from app.api.v1.dependencies.flagsmith import client_for_workspace
from app.core.config import get_settings
from app.core.observability import configure_logging
from app.database.base import init_engine, session_factory
from app.integrations import outage_feed
from app.integrations.google_directory import GoogleDirectory
from app.integrations.slack import SlackClient
from app.services import alerts, jobs, status_watch
from app.services.actions import EXECUTE_JOB
from app.services.directory_admin import sync_due
from app.services.execution import make_handler

log = logging.getLogger("flagmesh.worker")
IDLE_SLEEP_SECONDS = 1.0
STALE_CHECK_SECONDS = 60.0


class Worker:
    def __init__(self) -> None:
        self.stopping = False
        self.handlers = {EXECUTE_JOB: make_handler(client_for_workspace)}

    def stop(self, *_: object) -> None:
        log.info("shutdown requested; finishing current job")
        self.stopping = True

    @staticmethod
    def sync_directories(session) -> None:
        """Google Workspace is pulled every 30 minutes; SCIM directories push on their own."""
        try:
            synced = sync_due(session, get_settings(), GoogleDirectory)
            if synced:
                log.info("directory sync", extra={"directories": synced})
        except Exception:
            session.rollback()
            log.exception("directory sync failed")

    @staticmethod
    def watch_status(session) -> None:
        settings = get_settings()
        try:
            feed = outage_feed.snapshot(wait_s=20.0)
            done = status_watch.run(session, feed["items"], settings.status_watch_min_impact)
            if done:
                log.info("status watch", extra={"signals": done})
        except Exception:
            session.rollback()
            log.exception("status watch failed")

    def watch_loop(self) -> None:
        """Own thread, so a slow status page never delays an approved change."""
        while not self.stopping:
            with session_factory()() as session:
                self.watch_status(session)
            for _ in range(get_settings().status_watch_seconds):
                if self.stopping:
                    return
                time.sleep(1)

    def alerts_loop(self) -> None:
        """Own thread: sends people's alerts (Slack, email, Teams) from the activity log."""
        while not self.stopping:
            with session_factory()() as session:
                try:
                    n = alerts.dispatch(session, get_settings(), SlackClient)
                    if n:
                        log.info("alerts sent", extra={"count": n})
                except Exception:
                    session.rollback()
                    log.exception("alert dispatch failed")
            for _ in range(get_settings().alerts_seconds):
                if self.stopping:
                    return
                time.sleep(1)

    def run(self) -> None:
        last_stale_check = 0.0
        while not self.stopping:
            with session_factory()() as session:
                if time.monotonic() - last_stale_check > STALE_CHECK_SECONDS:
                    requeued = jobs.recover_stale(session)
                    if requeued:
                        log.warning("requeued stale jobs", extra={"count": requeued})
                    self.sync_directories(session)
                    last_stale_check = time.monotonic()
                job = jobs.run_once(session, self.handlers)
            if job is None:
                time.sleep(IDLE_SLEEP_SECONDS)
            else:
                log.info("job finished", extra={"job_id": job.id, "status": job.status})


def main() -> None:
    configure_logging()
    init_engine(get_settings().database_url)
    worker = Worker()
    signal.signal(signal.SIGTERM, worker.stop)
    signal.signal(signal.SIGINT, worker.stop)
    log.info("worker started")
    if get_settings().status_watch_enabled:
        threading.Thread(target=worker.watch_loop, name="status-watch", daemon=True).start()
    threading.Thread(target=worker.alerts_loop, name="alerts", daemon=True).start()
    worker.run()


if __name__ == "__main__":
    main()
