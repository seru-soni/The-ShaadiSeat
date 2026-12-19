# Shaadi Seating Optimizer

Standalone Python optimization engine powered by **Google OR-Tools CP-SAT** for Shaadi Seating Solver.

## Setup

```bash
cd optimizer
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
```

## Run Local API Bridge

```bash
source .venv/bin/activate
uvicorn shaadi_optimizer.api:app --host 127.0.0.1 --port 8008 --reload
```

Vite proxies `/api/optimizer/*` → `http://127.0.0.1:8008/*`.

## Run Tests (including 400-guest stress benchmark)

```bash
source .venv/bin/activate
pytest -v -s
```
