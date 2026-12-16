# NEXUS

**Understand Your Machine. Visualize Its Power. Control Its Potential.**

NEXUS is a local-first computer intelligence and control center for Windows. It connects a 3D web interface to a Python Desktop Agent. The agent reads real hardware and telemetry from your computer. The backend analyzes the data with local rules. No paid API, cloud AI, or cloud database is used.

## What NEXUS does

- Shows live CPU, memory, GPU, storage, network, and battery data.
- Detects the actual CPU, RAM, GPU, drives, motherboard, battery, cooling sensors, and network adapters.
- Draws an interactive 3D reactor and a conceptual 3D laptop mainboard.
- Opens a detail panel for each hardware component: specifications, health evidence, longevity estimate, limitations, and recommendations.
- Detects bottlenecks only when sustained evidence exists.
- Rates future readiness for productivity, programming, multitasking, design, photo editing, video editing, gaming, and 3D rendering.
- Generates **My Laptop Future Report** and exports it as a PDF.
- Compares current hardware with proposed upgrades.
- Lists processes and installed Start Menu applications.
- Runs a small allowlist of Windows operations with explicit confirmation.
- Stores history, logs, alerts, reports, settings, and shortcuts in local SQLite.

## Architecture

```
React + Vite + TypeScript + Three.js
                |
        Local FastAPI backend (127.0.0.1:8000)
                |
        WebSocket (token protected)
                |
        Python Desktop Agent (127.0.0.1:8765)
                |
        Windows CIM, PowerShell, psutil, nvidia-smi
```

The frontend uses hash routes. The backend serves the built frontend at `http://127.0.0.1:8000` in production mode. In development, Vite serves the frontend at `http://127.0.0.1:5173` and proxies `/api` and `/ws` to the backend.

## Requirements

- Windows 10 or Windows 11.
- Python 3.11 or newer.
- Node.js 18 or newer and npm.
- Optional: an NVIDIA driver with `nvidia-smi` for NVIDIA GPU telemetry.
- No administrator rights are required for normal monitoring.

## Quick start

Open PowerShell in the `nexus` folder and run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-nexus.ps1
```

Or double-click `scripts\start-nexus.cmd`.

The script does these steps:

1. Creates `.venv` and installs Python packages if needed.
2. Installs frontend packages if `node_modules` is missing.
3. Builds the frontend if `frontend\dist` is missing.
4. Starts the Desktop Agent and the backend.
5. Opens `http://127.0.0.1:8000`.

Use development mode with Vite:

```powershell
.\scripts\start-nexus.ps1 -Dev
```

Force a new frontend build:

```powershell
.\scripts\start-nexus.ps1 -Build
```

Stop all NEXUS processes:

```powershell
.\scripts\stop-nexus.ps1
```

or double-click `scripts\stop-nexus.cmd`.

## Manual start

Use three terminals from the `nexus` folder.

```powershell
# Terminal 1: Desktop Agent
cd desktop-agent
..\.venv\Scripts\python.exe main.py
```

```powershell
# Terminal 2: backend
cd backend
..\.venv\Scripts\python.exe main.py
```

```powershell
# Terminal 3: frontend (development)
cd frontend
npm run dev
```

Open `http://127.0.0.1:5173`.

For production, run `npm run build` in `frontend`, then start only the agent and backend. Open `http://127.0.0.1:8000`.

## First run

The first hardware detection can take 10–30 seconds. The agent reads Windows CIM data, the battery report, `nvidia-smi`, and psutil counters. The UI shows `UNKNOWN`, `UNAVAILABLE`, or `INSUFFICIENT DATA` when a sensor is missing. NEXUS does not invent values.

The shared local token is created at `nexus/.nexus_token`. The backend and agent use it to authenticate their WebSocket link. Keep this file private. It is ignored by Git.

## Project structure

```
nexus/
├── frontend/          React, Vite, TypeScript, Tailwind, Three.js
│   └── src/
│       ├── components/    layout and shared UI
│       ├── pages/         all screens
│       ├── modules/       analysis cards
│       ├── three/         3D reactor, mainboard, network flow
│       ├── hardware/      component metadata
│       ├── hooks/         hash routing
│       ├── services/      REST and WebSocket clients
│       ├── stores/        Zustand state
│       └── styles/        design system
├── backend/           FastAPI, SQLite, analysis, reports
│   ├── api/           REST routes and schemas
│   ├── intelligence/  health, longevity, bottlenecks, readiness, compare, report
│   ├── monitoring/    history buffer
│   ├── reports/       PDF generator
│   ├── websocket/     frontend hub and agent bridge
│   └── database/      SQLite schema and queries
├── desktop-agent/     Python agent
│   ├── collectors/    telemetry, processes, apps, GPU
│   ├── controllers/   allowlisted Windows actions
│   ├── hardware_detection/ CIM, PowerShell, battery, NVIDIA
│   └── security/      token and process protection
├── docs/              architecture, security, API
├── scripts/           start and stop scripts
├── requirements.txt
└── README.md
```

## Data and privacy

- The backend and agent bind to `127.0.0.1` only.
- The frontend never sends shell commands. It sends fixed action names.
- The agent accepts only allowlisted actions.
- Disruptive actions need explicit confirmation.
- Critical Windows processes are protected from termination.
- No personal files are read. Application discovery reads Start Menu shortcuts only.
- No packet contents are inspected.
- No data leaves the computer.

See [docs/SECURITY.md](docs/SECURITY.md) for details.

## Share read-only through Cloudflare

NEXUS reads real hardware, so the data must come from a running computer. A static cloud host cannot show it. Instead, share the running install through a Cloudflare Tunnel. Visitors read the data, but they cannot control the computer.

1. Download `cloudflared-windows-amd64.exe` from the [Cloudflare releases page](https://github.com/cloudflare/cloudflared/releases) and save it as `tools\cloudflared.exe`.
2. Run `scripts\share-public.ps1`. Stop a local-mode backend first.
3. The script prints the public link and the access key. Send both to the people who may view NEXUS.

How the public mode works:

- The public link opens a self-scan page. Each visitor sees the components of **their own** device, read by their browser on that device. This page needs no key and sends no data anywhere.
- The browser can read the core count, a rounded memory value, the graphics adapter name, the display, the battery status, and network hints. Missing values stay marked as unavailable.
- A visitor who needs the shared computer clicks **Shared computer** and enters the access key.
- The backend starts with `NEXUS_PUBLIC_MODE=1` and a shared `NEXUS_ACCESS_KEY` from `.nexus_access_key`.
- Every `/api` call needs the key. The browser asks for it once and keeps it in local storage.
- GET requests are allowed, so all readings and the PDF report work.
- State-changing calls return 403. Control, launcher, settings, and data clearing are disabled.
- The key is a random value in `.nexus_access_key`. It is not committed to Git.
- Quick tunnels get a new random link on every start, and the link stops when `cloudflared` stops. For a stable address, create a named tunnel in your Cloudflare account with your own domain.
- Stop the tunnel with `Get-Process cloudflared | Stop-Process`.
- The same frontend build also works on a static host such as Cloudflare Pages. With no backend, the site shows only the self-scan page.

## What NEXUS cannot detect

Windows does not expose every sensor on every computer. NEXUS shows the gap instead of guessing.

- CPU temperature may be unavailable when the ACPI thermal zone is blocked.
- Fan speed may be unavailable.
- SSD SMART wear counters may be unavailable. Windows Storage health is used when present.
- The physical mainboard layout is not exposed. The 3D board is a conceptual representation.
- NEXUS has no benchmark database. It does not guarantee frame rates, completion times, or performance gains.
- Longevity estimates are qualified ranges, not failure dates.

## Checks

```powershell
cd frontend
npm run build

cd ..\backend
..\.venv\Scripts\python.exe -m py_compile main.py runtime.py api\routes.py api\schemas.py intelligence\*.py reports\pdf.py websocket\*.py database\db.py monitoring\history.py system_control\*.py
```

## Troubleshooting

**Agent offline**

Start the Desktop Agent. Check `logs\agent.log`. Confirm that port 8765 is free.

**Backend offline**

Check `logs\backend.log`. Confirm that port 8000 is free. The backend retries the agent connection automatically.

**No CPU temperature**

This is a firmware or driver limitation. Install a local monitoring driver such as LibreHardwareMonitor if you want CPU thermal data. NEXUS does not require it.

**PDF export fails**

Check `logs\backend.log`. The PDF is generated locally with ReportLab. No network access is needed.

**Frontend shows old data**

Use the refresh button in the top bar. The WebSocket reconnects automatically after a backend restart.

## License

Local personal project. Use and modify it for your own computer.
