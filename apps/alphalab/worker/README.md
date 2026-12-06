# AlphaLab worker (template for the private repo)

These files are copied into a **private** GitHub repo (`tomwm/alphalab-worker`,
DECISIONS.md D2). That repo holds only the schedules and the secrets; each run
checks out the public `tomwm/tomwm-lab` repo at `main` and runs an AlphaLab job
against Turso.

Private, so: no 60-day schedule switch-off, private logs, secrets never near
the public repo, and no commits to the public repo's `main`.

## Secrets to set in the private repo

| Secret | What |
|---|---|
| `TURSO_DATABASE_URL` | libsql://… URL of the AlphaLab database |
| `TURSO_AUTH_TOKEN` | Turso token with write access |
| `EDGAR_USER_AGENT` | "AlphaLab research <contact email>" (D5) |

Later phases add `ANTHROPIC_API_KEY`.

## Schedule (UTC)

| Workflow | When | Runs |
|---|---|---|
| `daily.yml` | 23:00 Mon–Fri | prices, fx, rates, fundamentals |
| `weekly.yml` | 22:30 Fri | snapshot |

Every job is idempotent per date, so a re-run (or a delayed cron) is safe.
