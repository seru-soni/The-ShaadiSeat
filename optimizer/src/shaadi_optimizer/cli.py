from __future__ import annotations

import json
import sys
from pathlib import Path

from .models import SolveRequest
from .solver import solve_seating


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: python -m shaadi_optimizer.cli <input.json>", file=sys.stderr)
        sys.exit(1)
    payload = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    req = SolveRequest.model_validate(payload)
    res = solve_seating(req)
    print(res.model_dump_json(indent=2))


if __name__ == "__main__":
    main()
