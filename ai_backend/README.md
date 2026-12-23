# SupplySync AI — Python FastAPI + LangGraph Multi-Agent Control Tower (PS-05)

Neuro-Symbolic FastAPI + **LangGraph** cyclic multi-agent backend powering the 5 specialized SupplySync AI Control Tower agents, connected securely to Cloud Firestore via the Firebase Admin SDK.

## 5-Agent Cyclic Architecture (`app/graph/workflow.py`)

```
[1] Demand & Inventory Forecast Agent (statsmodels ETS + Safety Stock / ROP)
        │
        ▼
[2] Disruption & Risk Sensing Agent (NetworkX Multi-Tier Cascade Graph + Baseline KPIs)
        │
        ▼
[3] Route & Allocation Solver Agent (Google OR-Tools CBC MILP: 3 Pareto Plans) ◄──┐◄──┐
        │                                                                          │   │
        ▼                                                                          │   │
[4] Procurement & Execution Coordinator (Cost vs. SLA Negotiation) ────────────────┘   │
        │                                                                              │
        ▼                                                                              │
[5] Critic & Guardrail Verifier (Feasibility / Stock / MOQ / Corridor Audit) ──────────┘
        │                                             (Self-healing retry loop)
        ▼
[6] Closed-Loop Directive Executor (Commits Orders, Reroutes, Notifications & KPI Snapshots)
```

## Dependency Breakdown

| Library | Used By | Purpose |
|---|---|---|
| `fastapi`, `uvicorn`, `pydantic`, `httpx` | API Core & LLM | REST endpoints, strict Pydantic v2 validation, Gemini/Groq HTTP client with deterministic fallback |
| `langgraph` | Multi-Agent Orchestrator | Stateful cyclic directed graph with negotiation & Critic self-healing edges |
| `firebase-admin`, `google-cloud-firestore` | Core / Persistence | Verify Firebase ID tokens, read 14 operational collections, stream `agentRuns` & commit directives |
| `pandas`, `numpy`, `scikit-learn`, `statsmodels` | Agent 1 (Demand Forecasting) | ETS smoothing, moving-average/trend forecasting, safety stock & ROP |
| `networkx` | Agent 2 & 3 (Network & Cascade) | Multi-tier supply graph, blocked corridor exclusion & blast-radius propagation |
| `ortools` | Agent 3 (MILP Pareto Solver) | CBC/GLOP multi-objective optimization computing Min-Cost, Balanced & Max-SLA plans |

## Setup & Run (Windows PowerShell)

```powershell
cd ai_backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Or simply double-click `run.bat` in the repository root — it automatically launches both the Python AI Backend (port `8000`) and Expo!

## Core PS-05 Endpoints

- `GET  /health` — Live readiness (`langgraphReady`, `ortoolsReady`, `firebaseAdminReady`, `llmEngine`)
- `GET  /api/v1/scenarios` — 4 preset cascading disruption scenarios
- `GET  /api/v1/network/{business_id}` — Multi-tier supply chain graph snapshot
- `POST /api/v1/runs/start` — Runs full 5-agent cyclic LangGraph Control Tower and streams telemetry to `agentRuns/{runId}`
- `GET  /api/v1/runs/business/{business_id}` — Lists historical runs & audit traces
- `POST /api/v1/runs/{run_id}/execute` — Commits approved Pareto plan into live Firestore (`orders`, `shipments`, `shipmentEvents`, `notifications`, `auditLogs`, `kpiSnapshots`)
- `POST /api/v1/benchmark/run` — Runs all 4 cascading scenarios and reports verifiable Before-vs-After KPI gains

## Automated Tests

```powershell
cd ai_backend
.\.venv\Scripts\python.exe -m pytest tests -v
```
