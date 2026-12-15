# NEXUS Local API

Base URL: `http://127.0.0.1:8000/api`

All responses are JSON unless noted. Errors use `{"detail": "..."}`.

## Read endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Backend health and agent connection |
| GET | `/bootstrap` | Inventory, telemetry, analysis, settings, options, status |
| GET | `/status` | Agent and backend status |
| GET | `/history?limit=180` | Stored telemetry history |
| GET | `/analysis` | Full analysis result |
| GET | `/processes` | Live process snapshot |
| GET | `/apps` | Installed Start Menu applications |
| GET | `/launcher` | Shortcuts, favorites, recent launches |
| GET | `/settings` | Current settings |
| GET | `/logs?limit=200&category=&severity=&search=` | System logs |
| GET | `/alerts?include_resolved=true&limit=200` | Alert history |
| GET | `/intelligence` | Insights and active rules |
| GET | `/report` | Current report payload |
| GET | `/report/history?limit=20` | Stored reports |
| GET | `/report/pdf` | PDF download |
| GET | `/data/stats` | Row counts, database size, path |

## Actions

### Refresh hardware

`POST /hardware/refresh`

No body. Returns the new inventory and analysis.

### Reconnect agent

`POST /agent/reconnect`

No body. Requests a new agent connection.

### Terminate a process

`POST /processes/terminate`

```json
{
  "pid": 1234,
  "confirm": true,
  "expected_name": "example.exe"
}
```

The agent rejects protected processes and name mismatches.

### Windows control

`POST /control`

```json
{
  "action": "lock",
  "confirm": true
}
```

Allowed actions: `lock`, `sleep`, `restart`, `shutdown`, `open_explorer`, `open_settings`, `open_task_manager`.

`lock`, `sleep`, `restart`, and `shutdown` need `confirm: true`.

### Launcher

`POST /launcher/launch`

```json
{ "app_id": "start-menu-id" }
```

or

```json
{ "shortcut_id": 1 }
```

`POST /launcher/shortcuts`

```json
{
  "name": "My tool",
  "target": "C:\\Tools\\tool.exe",
  "args": "--safe"
}
```

Target must be an absolute `.exe` or `.lnk` path, or an `http(s)` URL.

`DELETE /launcher/shortcuts/{id}`

`PUT /launcher/favorites`

```json
{ "favorites": ["app-id-1", "app-id-2"] }
```

### Settings

`PUT /settings`

Send only the fields to change:

```json
{
  "theme": "midnight",
  "quality": "medium",
  "refresh_rate_ms": 2000,
  "notifications": true,
  "workload_profile": "balanced",
  "report_owner": "Lutza",
  "history_retention_points": 3600
}
```

`POST /settings/reset`

No body.

### Reports

`POST /report/generate`

No body. Generates and stores a report.

`GET /report/pdf`

Returns `application/pdf` with a download filename.

### Comparison

`POST /compare`

Send only the proposed fields that differ from the current hardware:

```json
{
  "ram_gb": 32,
  "storage_gb": 1024,
  "storage_type": "SSD",
  "gpu_name": "Example GPU",
  "gpu_vram_gb": 8,
  "cpu_name": "Example CPU",
  "cpu_cores": 8,
  "cpu_threads": 16,
  "cpu_base_ghz": 3.2
}
```

The response contains `comparisons`, `workload_impact`, `summary`, `recommendations`, `caveats`, and `warnings`.

### Local data

`POST /data/clear`

```json
{ "scope": "logs", "confirm": true }
```

Scopes: `history`, `logs`, `reports`, `alerts`, `all`.

## WebSocket

Frontend: `ws://127.0.0.1:8000/ws`

Messages from the backend:

- `status`
- `settings`
- `telemetry`
- `analysis`
- `hardware`
- `alerts`
- `log`
- `pong`

The frontend sends only `{"type": "ping"}`.

Agent: `ws://127.0.0.1:8765/ws?token=<token>`

The agent sends `hello`, `telemetry`, `hardware`, `response`, and `error`.
