# ShaadiSeat — Local AWS SAM Integration

Minimal AWS SAM application packaging a single Python 3.13 (`arm64`) Lambda (`ValidateSeatingFunction`) behind `AWS::Serverless::HttpApi` (`POST /validate-seating`). It reuses `shaadi_optimizer.validator.validate_assignments`, `shaadi_optimizer.models`, and `shaadi_optimizer.db.DynamoRepository` without bundling heavy OR-Tools binaries (only `pydantic` and `boto3`).

> No AWS account, credentials, or cloud deployment are required to build and test this locally.

## Prerequisites
- Docker Desktop running (with existing `amazon/dynamodb-local` container on port `8000` for the DynamoDB test)
- AWS SAM CLI (`sam --version` — verified with `1.175.0`)
- On macOS with Docker Desktop (when `/var/run/docker.sock` is not symlinked), export `DOCKER_HOST` in your shell:
  ```bash
  export DOCKER_HOST="unix://$HOME/.docker/run/docker.sock"
  ```

## Syncing Shared Code (if `optimizer/src/shaadi_optimizer/` changes)
```bash
cp optimizer/src/shaadi_optimizer/{config,db,models,validator}.py infra/sam/src/shaadi_optimizer/
```
*(Do not overwrite `infra/sam/src/shaadi_optimizer/__init__.py`, which intentionally skips importing `solver`/OR-Tools.)*

## 1. Validate & Build
```bash
cd "/Users/serusoni/The ShaadiSeat/infra/sam"
export DOCKER_HOST="unix://$HOME/.docker/run/docker.sock"
sam validate --region ap-south-1
sam build --use-container
```
Verified output:
- `template.yaml is a valid SAM Template.`
- `Build Succeeded` (`.aws-sam/build`, `python3.13`, `arm64`, 2m18s on first image pull).

## 2. Direct Local Invocations (`sam local invoke`)
```bash
cd "/Users/serusoni/The ShaadiSeat/infra/sam"
export DOCKER_HOST="unix://$HOME/.docker/run/docker.sock"

# A) Valid inline seating plan (no DynamoDB needed)
sam local invoke ValidateSeatingFunction \
  -e events/validate_valid_inline.json \
  --env-vars env.json

# B) Conflicting inline seating plan (capacity + wheelchair + separation violations)
sam local invoke ValidateSeatingFunction \
  -e events/validate_conflict_inline.json \
  --env-vars env.json

# C) Live DynamoDB Local validation against seeded event & latest saved plan
sam local invoke ValidateSeatingFunction \
  -e events/validate_event_dynamodb.json \
  --env-vars env.json
```

## 3. Verified Local Test Results (`2026-12-20`)
| Test Event | Duration | Result |
|---|---|---|
| `events/validate_valid_inline.json` | `377.53 ms` | HTTP `200`, `source: "inline"`, `valid: true`, `violation_count: 0` |
| `events/validate_conflict_inline.json` | `322.62 ms` | HTTP `200`, `source: "inline"`, `valid: false`, `violation_count: 3` (`CAPACITY_EXCEEDED`, `ACCESSIBILITY_VIOLATION`, `SEPARATION_VIOLATION`) |
| `events/validate_event_dynamodb.json` | `806.35 ms` | HTTP `200`, `source: "dynamodb"`, `event_id: "evt-ananya-arjun-ceremony"`, `plan_id: "plan-fc1fb68716"`, `plan_version: 2`, `plan_status: "draft"`, `confirmed_guests: 1`, `active_tables: 2`, `hard_rules_checked: 0`, `valid: true`, `violation_count: 0` |

## 4. Optional: Local HTTP API Gateway (`sam local start-api`)
```bash
cd "/Users/serusoni/The ShaadiSeat/infra/sam"
export DOCKER_HOST="unix://$HOME/.docker/run/docker.sock"
sam local start-api --port 3001 --env-vars env.json
```
In another terminal:
```bash
curl -X POST http://127.0.0.1:3001/validate-seating \
  -H "Content-Type: application/json" \
  -d @events/validate_event_dynamodb.json
```
*(Note: `sam local start-api` was documented above; direct `sam local invoke` was executed and verified end-to-end.)*

## What Each Test Demonstrates
- **`validate_valid_inline.json`**: Wheelchair user + paired caregiver seated together on a warm, accessible table passes every hard constraint.
- **`validate_conflict_inline.json`**: Two guests exceeding table capacity, wheelchair user at a non-accessible table, and a `must_separate` pair sharing a table are all caught with structured conflict codes and suggestions.
- **`validate_event_dynamodb.json`**: Lambda connects from inside Docker to the existing `the-shaadiseat-dynamodb` container via `boto3` + `http://host.docker.internal:8000`, reads the real seeded event, guests, venue, rules, and latest saved plan (`plan-fc1fb68716`, v2), and validates it with the shared `shaadi_optimizer.validator` logic.
