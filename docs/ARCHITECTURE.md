# NEXUS Architecture

## Overview

NEXUS has three local processes:

| Process | Address | Role |
| --- | --- | --- |
| Frontend | `127.0.0.1:5173` (dev) or `127.0.0.1:8000` (built) | React UI and 3D views |
| Backend | `127.0.0.1:8000` | REST API, WebSocket hub, analysis, SQLite, PDF |
| Desktop Agent | `127.0.0.1:8765` | Hardware detection, telemetry, Windows actions |

The backend connects to the agent over a WebSocket. The agent sends telemetry every second by default. The backend recomputes analysis on each telemetry tick and broadcasts the result to all frontend clients.

## Data flow

```
Windows APIs
  |  CIM, PowerShell, psutil, nvidia-smi, powercfg
  v
Desktop Agent
  |  hello (hardware inventory)
  |  telemetry (1 s)
  |  responses to RPC requests
  v
Backend runtime
  |  normalize and store history
  |  recompute health, longevity, bottlenecks, readiness, insights
  |  sync alerts and logs
  v
Frontend WebSocket + REST
  |  Zustand store
  v
React pages and Three.js scenes
```

## Desktop Agent

The agent starts hardware detection before it accepts requests. Detection uses:

- PowerShell CIM for CPU, memory modules, GPU adapters, drives, battery, BIOS, baseboard, and network adapters.
- `powercfg /batteryreport /xml` for design capacity and full-charge capacity.
- `nvidia-smi` for NVIDIA utilization, temperature, and dedicated memory.
- psutil for live CPU, memory, disk, network, and process counters.

The agent keeps a cached thermal read for 10 seconds. A missing sensor returns `null` or an empty list. The agent never fills a missing value with a random number.

The agent exposes these WebSocket messages:

- `hello`: version, hardware inventory, application count.
- `telemetry`: live metrics.
- `hardware`: refreshed inventory.
- `response`: result for a request id.
- `error`: invalid message.

Request types: `ping`, `set_interval`, `refresh_hardware`, `get_processes`, `get_apps`, `control`.

## Backend

`runtime.py` owns the shared state:

- Latest inventory and telemetry.
- History buffer and SQLite persistence.
- Analysis result.
- Settings.
- Agent bridge and frontend hub.

The analysis pipeline runs in this order:

1. Component intelligence (`intelligence/components.py`).
2. Health assessment (`intelligence/health.py`).
3. Longevity estimates (`intelligence/longevity.py`).
4. Bottleneck detection (`intelligence/bottleneck.py`).
5. Readiness (`intelligence/readiness.py`).
6. Insights and alerts (`intelligence/insights.py`).
7. Report assembly (`intelligence/report.py`).

Health uses measured indicators only. A missing sensor produces `UNKNOWN`, not a low score. Utilization alone is not treated as damage. A CRITICAL component caps the overall status at FAIR.

Longevity separates three ideas:

- Physical lifespan: not predicted.
- Useful performance lifespan: a qualified range.
- Reliability: based on available health indicators.

Every estimate includes confidence, evidence, workload assumptions, and limitations.

## Database

SQLite file: `backend/data/nexus.db`.

| Table | Contents |
| --- | --- |
| `settings` | Key/value settings |
| `logs` | Timestamped events with category, severity, message, details |
| `metrics_history` | CPU, RAM, GPU, disk, network, temperature, frequency samples |
| `snapshots` | Hardware inventory snapshots |
| `shortcuts` | Custom launcher shortcuts |
| `reports` | Stored report payloads |
| `alerts` | Active and resolved alerts |

History retention is controlled by the `history_retention_points` setting.

## Frontend

The frontend uses hash routing, so the backend can serve it without a router rewrite rule.

Routes:

| Hash | Page |
| --- | --- |
| `#/overview` | System overview and NEXUS Core |
| `#/hardware` | 3D Hardware Explorer |
| `#/analysis` | Health, longevity, bottlenecks, readiness, insights |
| `#/compare` | Upgrade simulator |
| `#/report` | My Laptop Future Report |
| `#/cpu` | CPU monitor |
| `#/memory` | Memory monitor |
| `#/gpu` | GPU monitor |
| `#/storage` | Storage monitor |
| `#/network` | Network flow |
| `#/processes` | Process manager |
| `#/control` | Windows Control Center |
| `#/launcher` | Application launcher |
| `#/intelligence` | System intelligence |
| `#/logs` | System logs |
| `#/settings` | Settings |

Zustand holds bootstrap data, live telemetry, analysis, settings, alerts, and toasts. The WebSocket client reconnects with backoff and resyncs with `/api/bootstrap` after a reconnect.

## 3D rendering

- `three/NexusCore.tsx`: reactor scene, orbit controls, hotspots, fullscreen, standby state.
- `three/reactorParts.tsx`: shader core, rings, RAM ticks, storage arcs, network streams, particles.
- `three/MotherboardScene.tsx`: conceptual laptop mainboard with CPU, RAM, GPU, SSD, battery, fans, heat pipes, and network card.
- `three/HardwareExplorer.tsx`: component chips, selection, camera focus, detail panel.
- `three/NetworkFlow.tsx`: animated network streams.

Reactor intensity uses real metrics. When a metric is unavailable, the scene shows an unavailable state. The mainboard is labeled as a conceptual representation because Windows does not expose the physical board layout.

## Performance controls

- 3D quality: high, medium, low.
- Animation intensity: low, medium, high.
- Performance mode: low 3D quality and no expensive backdrop blur.
- Refresh rate: 500, 1000, 2000, or 5000 ms.
- History retention: 600 to 14,400 points.
- Lazy-loaded pages.
- Limited particle counts and capped pixel ratio.
