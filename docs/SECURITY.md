# NEXUS Security and Privacy

NEXUS controls parts of Windows. It is built to keep that control narrow, local, and visible.

## Local-only network

- The backend binds to `127.0.0.1:8000`.
- The Desktop Agent binds to `127.0.0.1:8765`.
- The Vite development server binds to `127.0.0.1:5173`.
- CORS allows only localhost origins.
- No system control endpoint is exposed to the network.

## Public read-only sharing (optional)

NEXUS stays local by default. `scripts\share-public.ps1` starts the backend with `NEXUS_PUBLIC_MODE=1` and opens a Cloudflare Tunnel, so other people can view the readings.

- The public link first shows a self-scan page. That page reads the visitor's own device with browser APIs on the visitor's computer. It sends and receives no NEXUS data, so it needs no key.
- A shared access key (`NEXUS_ACCESS_KEY`, stored in `.nexus_access_key`) is required on every `/api` call and on the `/ws` socket. A visitor clicks **Shared computer** to enter it.
- In public mode the gate accepts GET only. Control, launcher, settings, and data clearing return 403.
- The key is compared with a constant-time check.
- The tunnel is an outbound connection from this computer. No inbound port is opened on the router.
- Anyone with both the link and the key can read the hardware readings and the report.
- Close access by stopping the tunnel: `Get-Process cloudflared | Stop-Process`.

## Shared local token

The backend and agent share a random token in `nexus/.nexus_token`.

- The token is created on first run with `secrets.token_urlsafe(32)`.
- The agent rejects a WebSocket connection when the token is missing or wrong.
- The token file is ignored by Git.
- Set `NEXUS_TOKEN` to use a token from the environment instead.

The frontend WebSocket has no token because it is localhost-only and read-only. The frontend cannot send control commands over its WebSocket.

## Fixed action allowlist

The backend accepts only these control actions:

- `lock`
- `sleep`
- `restart`
- `shutdown`
- `open_explorer`
- `open_settings`
- `open_task_manager`

Any other action is rejected before it reaches the agent.

## Explicit confirmation

`lock`, `sleep`, `restart`, and `shutdown` require `confirm: true` in the request body. The UI shows a confirmation dialog first. A request without confirmation returns HTTP 400.

Process termination also requires `confirm: true` and the expected process name. The agent checks the name before it terminates the process.

## Protected processes

The agent blocks termination of critical Windows processes. The list includes core system processes such as `System`, `Registry`, `smss.exe`, `csrss.exe`, `wininit.exe`, `winlogon.exe`, `services.exe`, `lsass.exe`, `svchost.exe`, `explorer.exe`, and others. The UI marks protected processes and disables termination.

## No shell from the frontend

The frontend never sends a command string. It sends a fixed action name and validated fields.

- Process termination sends a numeric PID and an expected name.
- Launcher shortcuts accept only an absolute `.exe` or `.lnk` path, or an `http(s)` URL.
- Shortcut arguments are stored as text and passed to the agent, not to a shell.
- The agent uses Windows APIs and fixed PowerShell scripts. It does not run arbitrary user input.

## Input validation

FastAPI/Pydantic validates every request body:

- Action names use a literal type.
- PIDs are positive integers.
- Confirmation flags are booleans.
- Shortcut targets are checked with a validator.
- Settings values are checked against allowed choices.
- Log filters are checked against known categories and severities.
- History and log limits are bounded.

## Execution feedback and logs

Every control operation, process termination, launch, settings change, report export, and data clear writes a local log entry. The UI shows a toast with the result. Errors are shown to the user and logged.

## Data handling

NEXUS stores only:

- Hardware inventory snapshots.
- Monitoring history.
- System logs.
- Settings.
- Launcher shortcuts and favorites.
- Reports.
- Alert history.

NEXUS does not read personal files, inspect packet contents, or send data to an external service. The PDF is generated locally with ReportLab.

## Local data controls

Settings > Local data can clear history, logs, reports, alerts, or all of them. Clearing requires confirmation. Settings and shortcuts are kept when "All local data" is cleared.

## Limitations

- A local process with the same user rights can read the token file. This is a local trust boundary, not a multi-user security boundary.
- The agent runs with the rights of the user who starts it. It does not request administrator rights.
- Windows may deny access to some sensors. NEXUS reports the gap and does not bypass the restriction.
