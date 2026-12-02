"""
Daily scheduler for VOC-ALL Sites Aggregator.
Triggers automatic smart-incremental scraping daily at 20:00 local server time.
"""

import threading
import logging
from datetime import datetime, timedelta
from typing import Dict, Any, Optional

logger = logging.getLogger(__name__)

_stop_event = threading.Event()
_scheduler_thread: Optional[threading.Thread] = None
_last_scheduled_date: Optional[str] = None


def get_next_run_datetime() -> datetime:
    """Calculates the next occurrence of 20:00 local time."""
    now = datetime.now()
    target_today = now.replace(hour=20, minute=0, second=0, microsecond=0)
    if now < target_today:
        return target_today
    return target_today + timedelta(days=1)


def get_scheduler_info() -> Dict[str, Any]:
    """Returns real-time status and schedule information."""
    next_dt = get_next_run_datetime()
    seconds_left = max(0, int((next_dt - datetime.now()).total_seconds()))
    is_alive = _scheduler_thread is not None and _scheduler_thread.is_alive()

    return {
        "enabled": True,
        "target_time": "20:00",
        "next_run_at": next_dt.strftime("%Y-%m-%d %H:%M:%S"),
        "next_run_in_seconds": seconds_left,
        "is_active": is_alive,
        "last_scheduled_date": _last_scheduled_date,
    }


def _scheduler_loop():
    global _last_scheduled_date
    from backend.app.services.aggregator_service import scraper_runner

    # Initialize last_scheduled_date from previous run if already run today
    if scraper_runner.last_run:
        last_started = scraper_runner.last_run.get("started_at", "")
        today_prefix = datetime.now().strftime("%Y-%m-%d")
        if last_started.startswith(today_prefix) and scraper_runner.last_run.get("trigger") == "scheduled":
            _last_scheduled_date = today_prefix

    logger.info("Aggregator daily scheduler started. Target: 20:00 every day.")

    while not _stop_event.is_set():
        try:
            now = datetime.now()
            today_str = now.strftime("%Y-%m-%d")

            # Check if it's 20:00 and hasn't run yet today
            if now.hour == 20 and now.minute == 0:
                if _last_scheduled_date != today_str:
                    logger.info("20:00 reached! Triggering scheduled aggregator scrape...")
                    _last_scheduled_date = today_str
                    started = scraper_runner.start(
                        site="all",
                        mode="smart_incremental",
                        pages=5,
                        trigger="scheduled"
                    )
                    if started:
                        logger.info("Scheduled aggregator scrape successfully started.")
                    else:
                        logger.warning("Scheduled aggregator scrape skipped: another scrape is already active.")

        except Exception as e:
            logger.error(f"Error in aggregator scheduler loop: {e}", exc_info=True)

        # Check every 25 seconds
        _stop_event.wait(timeout=25.0)

    logger.info("Aggregator daily scheduler stopped.")


def start_aggregator_scheduler():
    """Starts the background daily scheduler thread."""
    global _scheduler_thread, _stop_event
    if _scheduler_thread is not None and _scheduler_thread.is_alive():
        return

    _stop_event.clear()
    _scheduler_thread = threading.Thread(
        target=_scheduler_loop,
        name="AggregatorDailyScheduler",
        daemon=True
    )
    _scheduler_thread.start()


def stop_aggregator_scheduler():
    """Signals the scheduler thread to stop."""
    global _stop_event
    _stop_event.set()
