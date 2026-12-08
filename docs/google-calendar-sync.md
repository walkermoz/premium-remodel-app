# Google Calendar sync

Schedule changes trigger the existing background reconciliation. A Supabase
`pg_cron` job also invokes `/api/google-calendar/worker` every five minutes,
independently of browser activity and the GitHub workflow worker.

The backup uses the same reconciliation and event IDs as immediate/manual sync.
It selects active members with connected calendars, processes oldest attempts
first in bounded batches, and continues when a different business fails.

## Availability and Calendly

The private company calendar still shows the workspace schedule. Only timed tasks
and consultations explicitly assigned to the calendar's connected staff profile
are marked **Busy**. Everything else is **Free**, including date-only tasks,
multi-day scope items, project milestones, unassigned work, and another person's
assignments. Trade-contact assignment and the record's creator do not imply staff
attendance. Existing records without a staff assignment remain visible and Free.

Choose **Assigned staff member** when editing an item or scheduling a consultation.
This is separate from the assigned trade contact. Removing the time, clearing or
changing the staff assignment, or completing the item releases the block on the
next sync. Manual, save-triggered, initial and backup sync all use the same rule
and patch existing events, including their Free/Busy status.

Calendly must check the dedicated company calendar along with the user's primary
calendar. New Calendly bookings continue to go to the primary calendar.

## Production setup

The migration creates `servicebuddy-google-calendar-backup` inactive. Generate a
dedicated random credential of at least 32 characters and store the same value
in the production `GOOGLE_CALENDAR_CRON_SECRET` environment variable and Supabase
Vault under `servicebuddy_google_calendar_backup`. Deploy the worker before
activating the schedule:

```sql
select cron.alter_job(jobid, active := true)
from cron.job where jobname = 'servicebuddy-google-calendar-backup';
```

Requests carry a SHA-256 HMAC over `calendar-backup:<unix timestamp>`, accepted
for 90 seconds. The persistent credential stays out of the HTTP queue and cron
command. Public/member roles cannot call the scheduler or enumerate candidates.

## Verification

Inspect `cron.job` and `cron.job_run_details` for the named job. An enqueue run
completes when `pg_net` queues its HTTP request; inspect `net._http_response` for
the worker's HTTP status and processed/synced/failed counts. Successful calendar
reconciliation updates `remodel_google_calendar_connections.last_synced_at` and
clears `last_error`. A disconnected or inactive member is excluded.
