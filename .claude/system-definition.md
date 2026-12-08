# KUKA FM Middleware – System Definition

Specification (**what** to build) for all agents. Read it fully before any change.
It is an English distillation of `documentation/wiki.md` and `documentation/backlog.md` (both Slovak). If this file conflicts with code, this file wins; if it conflicts with `documentation/`, raise the conflict to the user.
How to work (agents, workflow, rules, conventions) is defined only in `CLAUDE.md`.

---

## 1. Purpose and scope

- **Current state:** KUKA AMR Fleet Manager (KUKA FM) runs standalone, not connected to ERP/PLM/WMS – operators dispatch and watch missions directly in its UI.
- **Goal:** a middleware that mediates mission control and monitoring for another (fictional) system and unifies access to KUKA FM through its own REST API and web UI.

```
Operator ──► Web UI ──► Middleware API ──► PostgreSQL
External system ──REST──► Middleware API ──REST + token──► KUKA FM
```

### Functional requirements
| ID | Requirement |
|---|---|
| FR1 | Dispatch a new mission through our endpoint, which calls KUKA FM `submitMission`. |
| FR2 | Cancel a running mission through our endpoint, which calls KUKA FM `cancelMission`. |
| FR3 | Periodically poll the state of active missions via the KUKA FM Query jobs API and store it in our DB. |
| FR4 | Periodically poll robot states (available / busy / offline) via the KUKA FM robot query API and store them in our DB. |
| FR5 | Keep the **history** of mission states (not only the last state) for basic reporting. |
| FR6 | Web UI with the list of missions and their current and historical state. |
| FR7 | Web UI with the list of robots and their current state. |

### Non-functional requirements
| ID | Requirement |
|---|---|
| NFR1 | Containerized, persistent database. |
| NFR2 | Our API is protected – an unauthorized / invalid request is rejected (API key per client, §6). |
| NFR3 | Every call to KUKA FM carries a valid `Authorization` token, checked before each call (needed from the very start, otherwise no call works). |
| NFR4 | Structured logs of our own activity and errors. |
| NFR5 | Deployable through a CI/CD pipeline (build, test, static analysis, redeploy). |

### Not in scope (unless the user decides otherwise)
- Robot status history (only the current robot state is stored).
- Operator login / users (API keys per client instead; §6).
- KUKA → middleware callbacks (polling only).

---

## 2. Actors

| Actor | Type | Description |
|---|---|---|
| Operator | primary (human) | Works with the web UI. |
| External system | primary (system) | Fictional ERP/WMS, calls our REST API. |
| Scheduler (polling) | primary (timer) | Internal service that periodically runs synchronization. |
| KUKA FM | secondary (system) | Executes missions, provides mission and robot states. |

---

## 3. Technology stack

| Area | Technology |
|---|---|
| Backend | ASP.NET Core minimal API (C#, current .NET LTS) |
| ORM / DB | Entity Framework Core + PostgreSQL |
| Background jobs | hosted / `BackgroundService` |
| Backend tests | xUnit + NSubstitute, plain `Assert` (no FluentAssertions), unit tests only |
| Frontend | Vue 3 + Vite + TypeScript, Vue Router; state in composables (no Pinia); plain scoped CSS with CSS custom properties from `DESIGN.md` (no Tailwind, no UI component library) |
| Frontend tests | Vitest – unit tests for composables and pure functions only (no component or E2E tests) |
| Web server | nginx (serves the SPA, proxies `/api`) |
| Containers | Docker + docker compose |
| CI/CD | Azure DevOps Pipelines (YAML) |
| Work tracking | Azure Boards (`documentation/backlog.csv`) |

### Approved dependencies (2026-10-21)

New packages and images still need the user's approval. Patch updates of the ones below don't.

| Area | Package / image | Version |
|---|---|---|
| NuGet | `Microsoft.EntityFrameworkCore.Design` | 10.0.13 |
| NuGet | `Npgsql.EntityFrameworkCore.PostgreSQL` | 10.0.3 |
| NuGet | `EFCore.NamingConventions` | 10.0.1 |
| NuGet | `Microsoft.EntityFrameworkCore.Relational` | 10.0.13, aligns the EF Core version so that `Design` can stay `PrivateAssets="all"` |
| .NET tool | `dotnet-ef` (local tool manifest) | 10.0.13 |
| NuGet (tests) | `xunit.v3` | 4.0.2 |
| NuGet (tests) | `NSubstitute` | 6.2.0, added in phase 6 |
| npm | `vue` | 3.5.44 |
| npm | `vue-router` | 5.4.0 |
| npm (dev) | `vite` | 8.3.5 |
| npm (dev) | `@vitejs/plugin-vue` | 6.0.10 |
| npm (dev) | `typescript` | 6.0.3, not 7.x because `vue-tsc` needs the TypeScript JS API |
| npm (dev) | `vue-tsc` | 3.3.13 |
| npm (dev) | `@vue/tsconfig` | 0.9.1 |
| npm (dev) | `vitest` | 5.0.5 |
| npm (dev) | `eslint` | 10.13.0 |
| npm (dev) | `eslint-plugin-vue` | 10.11.1 |
| npm (dev) | `@vue/eslint-config-typescript` | 14.9.0 |
| npm (dev) | `@types/node` | 24.x |
| Docker | `mcr.microsoft.com/dotnet/sdk`, `mcr.microsoft.com/dotnet/aspnet` | 10.0 (exact patch pinned) |
| Docker | `node` | 24.22.1-alpine |
| Docker | `nginx` | 1.30.6-alpine |
| Docker | `postgres` | 18.6-alpine |
| NuGet | `Serilog.AspNetCore` | 11.0.0, added in phase 8 (Seq logging) |
| NuGet | `Serilog.Sinks.Seq` | 9.1.0, added in phase 8 |
| Docker | `datalust/seq` | 2026.1.17182, added in phase 8 |
| Docker (tool) | `plantuml/plantuml` | 1.2026.9, renders `documentation/diagrams/*.puml` (approved 2026-11-26) |

Runtime: the app runs only in Docker Compose (Docker Desktop on the dev PC); .NET SDK 10.0.402 and Node 24 LTS on the host for builds, tests, lint and migrations.

- `dotnet test` runs on Microsoft.Testing.Platform (opted in via `backend/global.json`). For that reason the VSTest packages `xunit.runner.visualstudio` and `Microsoft.NET.Test.Sdk` are not used.
- The test project ignored exit code 8 ("zero tests ran") until the first tests; removed in phase 6.
- Dependency audit covers runtime packages only:
  - `npm audit --omit=dev --audit-level=high`.
  - `dotnet list package --vulnerable --include-transitive`.
  - Known dev-only finding: GHSA-vfj7-8cjw-p6xm (`braces` via `@vue/eslint-config-typescript`), no fixed version yet; re-check on every update.

---

## 4. KUKA FM integration

- All calls (`submitMission`, `cancelMission`, Query jobs, robot query) go through **one typed client**.
- **Token subprocess (wiki diagram 4.0, used by UC1, UC2, UC5, UC7):**
  1. Before a call, check the token in the cache.
  2. If missing or invalid, obtain a new token from KUKA FM and store it in the cache.
  3. Send the call with the `Authorization` header.
  4. On a `401` response, invalidate the token, obtain a new one and retry **at most once** (no infinite loop).
  5. Log successful and failed calls and authentication errors (never the token itself).
- KUKA FM base URL, credentials and intervals come from configuration (§11), never hardcoded.
- **Per KUKA manual ch. 4.7 (phase 5, §14 "Phase 5 scope"):** the access token is generated manually in the KUKA FM web UI and KUKA FM offers no API to issue or refresh it, so steps 1, 2 and 4 are not applicable. The token comes from configuration (`KukaFm:AccessToken`, optional); a 401 is logged as an authentication error and the call fails without retry; the operator generates a new token in the KUKA FM UI and puts it into configuration.
- **Vendor API reference (provided 2026-11-04):** `documentation/KUKA_AMR_Fleet_2.15_en-API (1)-1.pdf`, KUKA.AMR Fleet 2.15 V1, chapter 7. Use this reference for the vendor contract; our middleware API in §8 stays unchanged.
  - All four vendor operations use POST under `/interfaces/api/amr/`: `submitMission` (§7.1.1), `missionCancel` (§7.1.2), `jobQuery` (§7.1.5), `robotQuery` (§7.3.2). Our logical `cancelMission` operation maps to the vendor's `missionCancel`.
  - The reference specifies `Authorization: ${accessToken}`. Token acquisition is documented in the full manual KUKA.AMR Fleet 2.15, ch. 4.7 "Interface platform" → Authentication (pages 135–136; the PDF is kept locally, not in git): the token is generated manually in the KUKA FM web UI ("Generate an Access Token"), bound to the user account and shown again only after entering the account password; no token API and no expiry are documented. The header carries the raw token without a `Bearer` prefix.
  - Vendor payloads and numeric status codes must be mapped to the middleware DTOs and states; the middleware's mission types, actions and priority range are not changed just because the vendor supports more values. Mapping decisions: "Phase 5 scope" in §14.
- **Live verification is currently blocked by unavailable KUKA FM licenses** (user confirmation 2026-11-04). Local unit tests do not need those licenses. A passing local test suite must not be reported as a successful live KUKA integration test.

---

## 5. Business rules

### UC1 – Dispatch mission *(FR1)*
1. Actor provides mission parameters: mission type, target points (ordered steps), optionally a robot.
2. Authorize the request, validate input. Invalid → **400**, unauthorized → **401**; KUKA FM is not called in either case.
3. Call `submitMission` with a valid token.
4. On success store the mission with status `Created`/`Submitted` and the first history row; return the mission ID.
5. KUKA FM rejects or is unreachable → mission is `Failed`, the error is logged, API returns **502**.
6. Every attempt (also failed) is written to `AuditLog`.

### UC2 – Cancel mission *(FR2)*
1. Mission must exist (**404**) and must not be finished (**409**).
2. Call `cancelMission`.
3. On success set status `Cancelling` and write a history row.
4. The final `Cancelled` state is set only by mission sync (UC5) when KUKA FM confirms it.
5. Every attempt (also failed) is written to `AuditLog`. The UI asks for confirmation first.

### UC3 – List missions *(FR6)*
- Missions with current status, optional filter active / finished. Read **only from our DB**, KUKA FM is not called. UI refreshes continuously (real-time, see Q2).

### UC4 – Mission status history *(FR5, FR6)*
- From the mission detail, all history rows ordered by time. Unknown mission → **404**.

### UC5 – Mission sync *(FR3, FR5)*
1. Scheduler runs on an interval (e.g. 5 s).
2. Loads active missions (`Submitted`, `InProgress`, `Cancelling`) and calls Query jobs.
3. On a status change: update `Mission.Status`, append a history row.
4. A final status (`Completed`, `Cancelled`, `Failed`) sets `FinishedAt`.
5. Every processed mission gets `LastSyncedAt`; changes are saved in one transaction.
6. KUKA FM unreachable → error logged, retry in the next cycle.

### UC6 – List robots *(FR7)*
- Robots with state Available / Busy / Offline, read only from our DB, UI refreshes continuously.

### UC7 – Robot sync *(FR4)*
1. Scheduler runs on an interval and calls the robot query API.
2. KUKA state is mapped to Available / Busy / Offline (mapping: "Phase 5 scope" in §14).
3. New robots are inserted; existing ones get their state and `LastSeenAt` updated.
4. A failed call is logged and data stays unchanged.

### Mission state machine
```
[*] → Created            POST /api/missions
Created → Submitted      submitMission OK
Created → Failed         submitMission error
Submitted → InProgress   sync – robot started
Submitted → Cancelling   cancel
InProgress → Cancelling  cancel
InProgress → Completed   sync – finished
InProgress → Failed      sync – error
Cancelling → Cancelled   sync – confirmed
Submitted → Completed / Cancelled / Failed   sync – finished between two polls (phase 5)
Cancelling → Completed   sync – cancel arrived too late (phase 5)
InProgress → Cancelling  sync – cancelled in the KUKA FM UI (phase 5)
InProgress → Cancelled   sync – cancel confirmed between two polls (phase 5)
Cancelling → Failed      sync – job ended with an error (phase 5)
Submitted → Cancelling   sync – cancelled in the KUKA FM UI before start (phase 5)
```
- **Active** (synced by UC5): `Submitted`, `InProgress`, `Cancelling`.
- **Not final** (list filter `?state=active` and the Active tab, Q-D): every non-final status, i.e. also `Created`.
- **Cancellable** (UC2, Q-C): `Created`, `Submitted`, `InProgress`. `Cancelling` and final statuses → 409.
- **Phase 6 transition (Q-B):** without a KUKA client, cancel sets `Cancelling` locally with a history row (Source `Api`, message "cancel requested"); phase 5 inserts the `cancelMission` call before it. So `Created → Cancelling` exists too.
- **Final** (sets `FinishedAt`): `Completed`, `Cancelled`, `Failed`.
- Mapping to KUKA job states: see "Phase 5 scope" in §14.

---

## 6. Security and audit

- **API key per client (`ApiClient`):** one key for the operator web UI, one for the external system. Only the key **hash** is stored. A request without a valid key → **401**. Seeded keys come from configuration/secrets, never from the repo.
- If operator login is introduced later, `ApiClient` is replaced / extended by `User` and the FKs in `Mission` and `AuditLog` are redirected.
- **Audit vs. technical logs:** user operations (dispatch, cancel) go to the `AuditLog` table, including failed ones (acceptance criterion "all user operations are logged"). Technical structured logs (NFR4) go to stdout (compact JSON) and to Seq, not to the DB.

### Phase 8 security decisions (approved 2026-11-04)

- API keys use the `X-API-Key` header. All `/api` requests except `/api/health` require an active client. The authenticated client owns newly created missions.
- Q8: nginx supplies the `web-ui` key when no key header is supplied. An explicit header is forwarded unchanged, so the external system can authenticate with its own key and invalid keys are rejected. The web port is bound to `127.0.0.1`; access to the local UI authorizes operations as `web-ui`. This does not identify individual operators.
- Keys are independent random 32-byte lowercase hex values, provided through environment configuration. Only SHA-256 hashes are stored in the DB; startup updates configured key hashes without changing client IDs or reactivating disabled clients. No keys are bundled into frontend assets or image layers.
- Anonymous/missing/unknown-key 401 attempts go to technical logs only. `AuditLog.ApiClientId` remains required. Identified clients' failed create/cancel attempts, including invalid JSON and 404/409 responses, are audited.
- Logging (Serilog, decided 2026-11-25, replaces Q6/Q17): compact JSON to stdout and the same events to Seq (`http://seq:5341`, compose service `seq`, UI on http://localhost:5341 bound to 127.0.0.1, no Seq login). EF SQL command and `System.Net.Http` logging at Warning. Never log key/header/body values.
- Read endpoints and health checks do not create audit rows. Audit rows contain the action, client, final HTTP status, success flag, UTC timestamp and correlation ID; a nonexistent mission ID is retained in details rather than used as a foreign key.

---

## 7. Data model (PostgreSQL)

Source: wiki §5. Enums stored as strings (`HasConversion<string>()`), timestamps `timestamptz` (UTC).

| Table | Columns |
|---|---|
| `ApiClient` | `Id` int PK, `Name`, `KeyHash`, `Role`, `IsActive`, `CreatedAt` |
| `Robot` | `Id` int PK, `KukaRobotId`, `Name`, `Status`, `BatteryLevel` int, `CurrentNode`, `LastSeenAt`, `UpdatedAt` |
| `Mission` | `Id` uuid PK, `MissionCode`, `ExternalRef`, `MissionType`, `Priority` int, `Status`, `RobotId` FK?, `CreatedByClientId` FK, `CreatedAt`, `SubmittedAt`, `FinishedAt`, `LastSyncedAt`, `ErrorMessage` |
| `MissionStep` | `Id` int PK, `MissionId` FK, `Sequence` int, `NodeCode`, `Action` |
| `MissionStatusHistory` | `Id` bigint PK, `MissionId` FK, `PreviousStatus`, `Status`, `Source`, `Message`, `ChangedAt` – append-only |
| `AuditLog` | `Id` bigint PK, `ApiClientId` FK, `MissionId` FK?, `Action`, `Success`, `HttpStatus` int, `Details` jsonb, `CorrelationId`, `Timestamp` |

Relations: ApiClient 1–0..* Mission · ApiClient 1–0..* AuditLog · Robot 0..1–0..* Mission · Mission 1–1..* MissionStep · Mission 1–1..* MissionStatusHistory · Mission 0..1–0..* AuditLog.

| Table | Index / constraint | Reason |
|---|---|---|
| `Mission` | `UNIQUE (MissionCode)` | pairing with KUKA FM |
| `Mission` | `(Status)` | UC5 selects active missions, UI filters |
| `Mission` | `(CreatedAt DESC)` | mission list |
| `MissionStatusHistory` | `(MissionId, ChangedAt)` | mission timeline (UC4) |
| `Robot` | `UNIQUE (KukaRobotId)` | upsert in UC7 |
| `ApiClient` | `UNIQUE (KeyHash)` | client lookup on auth |
| `AuditLog` | `(Timestamp DESC)`, `(MissionId)` | operations overview |
| `MissionStep` | `UNIQUE (MissionId, Sequence)` | no duplicate step order (added, not in wiki) |

Schema is created by EF Core migrations applied on API startup.

### Physical schema (approved 2026-10-21)

- **Naming:** C# entities and properties PascalCase; PostgreSQL tables and columns **snake_case** via `EFCore.NamingConventions` (`UseSnakeCaseNamingConvention()`), e.g. `mission_status_history.changed_at`.
- **Nullability:** every column is NOT NULL except the ones listed below.
- **Strings:** `varchar(n)` with the lengths below.

| Table | Nullable columns | String lengths | Notes |
|---|---|---|---|
| `api_client` | – | `name` 100, `key_hash` 128, `role` 32 | `role` enum `Operator`, `ExternalSystem` |
| `robot` | `name`, `battery_level`, `current_node`, `last_seen_at` | `kuka_robot_id` 64, `name` 100, `status` 32, `current_node` 64 | `status` enum `Available`, `Busy`, `Offline` |
| `mission` | `external_ref`, `robot_id`, `submitted_at`, `finished_at`, `last_synced_at`, `error_message` | `mission_code` 64, `external_ref` 100, `mission_type` 64, `status` 32, `error_message` 1000 | `mission_code` generated by the middleware on creation (UNIQUE NOT NULL); `priority` default 2 (Q-F); `status` enum per the state machine (§5) |
| `mission_step` | – | `node_code` 64, `action` 64 | `action` stored as string, values `Load`, `Unload`, `Wait` (Q9) |
| `mission_status_history` | `previous_status`, `message` | `previous_status` 32, `status` 32, `source` 32, `message` 1000 | `source` enum `Api`, `Sync` |
| `audit_log` | `mission_id`, `http_status`, `details`, `correlation_id` | `action` 32, `correlation_id` 64 | `action` enum `DispatchMission`, `CancelMission`; `details` `jsonb` |

`mission_type` is stored as string, values `RACK_MOVE`, `ROLLER_MOVE`, `MOVE` validated by the API (Q9; `MOVE` added 2026-12-08).

**Delete behaviour:**
- `mission` → `mission_step`, `mission_status_history`: **Cascade**.
- `api_client` → `mission`, `audit_log` and `robot` → `mission`: **Restrict**.
- `mission` → `audit_log`: **SetNull** (the audit row stays).

---

## 8. Middleware REST API

Base path `/api`, JSON (camelCase), errors as RFC 7807 ProblemDetails, every endpoint except `/api/health` requires a valid API key.

| Method | Path | Purpose | Responses |
|---|---|---|---|
| POST | `/api/missions` | Dispatch (UC1) | 201 + id, 400, 401, 502 (ProblemDetails extension `missionId` of the `Failed` mission) |
| POST | `/api/missions/{id}/cancel` | Cancel (UC2) | 200, 401, 404, 409, 502 |
| GET | `/api/missions?state=active\|finished` | List (UC3), no `state` = all | 200, 401 |
| GET | `/api/missions/{id}` | Mission detail (UC4) | 200, 401, 404 |
| GET | `/api/missions/{id}/history` | Status history, ordered by time (UC4) | 200, 401, 404 |
| GET | `/api/robots` | Robots with state (UC6) | 200, 401 |
| GET | `/api/nodes` | Map nodes for the New mission form, in configuration order (UC1) | 200, 401 |
| GET | `/api/health` | Liveness / smoke check after deploy | 200 |

### Mission DTOs (phase 6)

- **Request `CreateMissionRequest`:**
  - `missionType`: `RACK_MOVE` | `ROLLER_MOVE` | `MOVE`. `MOVE` (vendor "robot only moves") requires every step action to be `Wait`; otherwise 400 on `steps[i].action`.
  - `priority?`: 1–3, default 2.
  - `robotId?`: must exist.
  - `externalRef?`: ≤100 characters.
  - `steps[]`: at least 2, each `{ nodeCode (1–64, not blank), action (Load | Unload | Wait) }`.
  - Validation errors → 400 `ValidationProblem` with keys like `steps[2].nodeCode`. The index is 0-based, matching the JSON array; the stored `sequence` is 1-based.
  - `missionType`, `action` and `state` match exactly and are case-sensitive.
- **Create response:** 201 `{ id, missionCode }` + `Location: /api/missions/{id}`.
- **`MissionSummary`** (list and cancel response): `id, missionCode, externalRef, missionType, priority, status, robotName, createdAt, lastSyncedAt`.
- **`MissionDetail`:** `MissionSummary` + `submittedAt, finishedAt, errorMessage, createdBy, steps[{ sequence, nodeCode, action }]`.
- **`NodeOption`** (`GET /api/nodes`): `code` (full KUKA node code, `{MapCode}-{FloorNumber}-{label}`, e.g. `Labak-CHTN-27`), `label` (map label, e.g. `27`). Read from configuration only (no KUKA call, no database, no audit). The API does not reject step node codes outside this list.
- **`MissionHistoryEntry`:** `previousStatus, status, source, message, changedAt`, ordered by `changedAt` ascending.
- The list is ordered by `createdAt` descending; an invalid `state` → 400. Cancel → 200 + `MissionSummary`.
- Enums are strings in JSON. Missing optional values are `null`.
- **Mission code (Q-A):** `M-{yyyy}-{NNNN}`. The year comes from `TimeProvider`; the number comes from a PostgreSQL sequence that never resets and is zero-padded to 4 digits.

### Robot DTOs (phase 7)

- **`RobotSummary`** (`GET /api/robots` returns an array): `id, kukaRobotId, name, status, batteryLevel, currentNode, currentMission, lastSeenAt, updatedAt`.
  - `status`: `Available` | `Busy` | `Offline`.
  - `currentMission`: `{ id, missionCode }` of the robot's newest non-final mission (by `createdAt`), or `null` (Q-N).
- The list is ordered by `name` ascending, robots without a name by `kukaRobotId` (Q-O). Empty table → `[]`.
- Enums are strings in JSON. Missing optional values are `null`.

DTOs for later endpoints are written here before they are implemented.

---

## 9. Frontend

Screens follow the mockups in `documentation/mockups/`. Their **visual language is binding** (user decision 2026-10-21): top bar with app name and KUKA FM / sync status, left navigation, tables and cards, status pills, battery bars. `DESIGN.md` is derived from them when the first screen is built. Product context: `PRODUCT.md`.

| Mockup | Screen | Use case |
|---|---|---|
| 6.1 | Missions list – status, filter active / finished, continuous refresh | UC3 |
| 6.2 | New mission – mission type, ordered target points, optional robot | UC1 |
| 6.3 | Mission detail – data + status timeline | UC4 |
| 6.4 | Cancel mission – confirmation dialog | UC2 |
| 6.5 | Robots – state Available / Busy / Offline, battery, node, continuous refresh | UC6 |

API calls via relative `/api/...`; the web UI uses its own API key (how it is provided to the browser → Q8). UI language English.

---

## 10. Containers and deployment

- `docker compose up` starts **web** (nginx + built SPA, proxies `/api`), **api** and **PostgreSQL** with a named volume; data survives container restarts.
- **CI:** build backend and frontend, run tests, static analysis; fails on any error; PR into main only with a green pipeline.
- CI configuration: `ci-cd/ci.yml` (Azure pipeline `kuka-middleware-ci`) on the team's self-hosted Windows agent (pool and agent name from the pipeline variables `AgentPoolName` / `AgentName`, Windows PowerShell 5.1 steps), built-in `UseDotNet@2`, `UseNode@1` and `PublishTestResults@2` tasks. Existing SDK/Node/package versions are used. No application secrets or live services are required. Setup and the required GitHub status check are in `ci-cd/README.md`.
- **CD:** `ci-cd/cd.yml` (Azure pipeline `kuka-middleware-cd`) on the same self-hosted agent, triggered by a successful `kuka-middleware-ci` run on `main` (manual runs possible). It mirrors the sources to `DeployPath`, fills `docker/.env.prod` placeholders from pipeline variables (secrets marked secret; teacher style, not a variable group), runs `docker compose build` + `up -d` on the local Docker Desktop (same compose project and volumes as local development, never `down -v`) and smoke-checks the web, `/api/health` and Seq; otherwise the pipeline fails. Secrets never enter appsettings or images. The optional KUKA FM token is the secret pipeline variable `KukaFmAccessToken`.

---

## 11. Configuration

All KUKA FM parameters (base URL, credentials, timeouts, mission defaults), sync intervals, DB connection and seeded API keys come from configuration / environment. The repo holds only defaults without credentials and `.env.example` with placeholders. Exact keys are defined in the phase that first uses them.

| Key (env) | Default | Notes |
|---|---|---|
| `KukaFm:BaseUrl` | `https://kukafm.its.fei` | absolute http(s) URL |
| `KukaFm:AccessToken` (`KUKA_FM_ACCESS_TOKEN` in `docker/.env`, secret pipeline variable `KukaFmAccessToken`) | empty | optional; sent raw as `Authorization` when set, never logged |
| `KukaFm:OrgId` | `UNIVERSAL` | vendor `orgId` |
| `KukaFm:CancelMode` | `FORCE` | FORCE / NORMAL / REDIRECT_END / REDIRECT_START |
| `KukaFm:TimeoutSeconds` | 10 | 1–300 |
| `KukaFm:WaitMillis` | 5000 | `waitingMillis` of Wait steps |
| `KukaFm:MapCode` | `Labak` | map part of node codes; required when `NodeLabels` is not empty |
| `KukaFm:FloorNumber` | `CHTN` | floor part of node codes; required when `NodeLabels` is not empty |
| `KukaFm:NodeLabels` | Labak map labels (2026-12-08) | node labels offered by `GET /api/nodes`; unique, not blank, built code ≤ 64 characters; empty list = no nodes offered |
| `Sync:RobotIntervalSeconds` / `Sync:MissionIntervalSeconds` | 5 / 5 | > 0 |
| `KUKA_FM_IP` (compose `extra_hosts`) | 147.175.126.137 | containers do not read the Windows hosts file |

---

## 12. Testing policy

- Unit tests for every acceptance criterion of a backend User Story (backlog `[TEST]` tasks), edge cases first:
  - UC1: missing / invalid fields, unauthorized, KUKA reject, KUKA unreachable → `Failed` + 502, audit row on every attempt.
  - UC2: unknown mission (404), each final status (409), already `Cancelling`, KUKA error.
  - UC3/UC4: active / finished filter, history order, 404.
  - Token: header present on every call when a token is configured, no header when it is not; 401 → logged as an authentication error and the call fails without retry.
  - UC5: no change, status change, each final status sets `FinishedAt`, `LastSyncedAt` set, KUKA unreachable.
  - UC7: new robot, existing robot updated, every KUKA state mapped, failed call leaves data unchanged.
  - Auth: missing / wrong / inactive API key → 401.
- Backend: **xUnit + NSubstitute**, plain `Assert`, no FluentAssertions, no EF InMemory / Testcontainers / integration tests. Use `[Theory]` for boundary sets.
- Frontend: **Vitest** unit tests for composables and pure functions only (polling start/stop and no overlap, form validation, state badge mapping). No component, snapshot or E2E tests.
- One behaviour per test; no tests for trivial DTOs or framework code.

---

## 13. Acceptance criteria

Epic (wiki §8):
- [ ] A new mission can be dispatched.
- [ ] A running mission can be cancelled.
- [ ] Running missions (updated in real time) and finished missions can be viewed.
- [ ] Robot states (updated in real time) can be viewed.
- [ ] Access to the KUKA FM API is secured by an access token.
- [ ] All operations performed by a user are logged.
- [ ] Testing and deployment are fully automated by a CI/CD pipeline.

Per User Story: `documentation/backlog.md` → **Akceptačné kritériá** (authoritative). The planner and reviewer map and check them one by one.

---

## 14. Open items

Questions, not decisions. Ask the user before implementing anything that depends on them.

| # | Question | Needed in phase |
|---|---|---|
| Q10 | Container hardening: run nginx as non-root (e.g. `nginxinc/nginx-unprivileged`, needs approval) and give the api a compose healthcheck (aspnet image has no curl). | 8 |
| Q12 | Robot name ordering is case-sensitive (`StringComparer.Ordinal`); switch to case-insensitive? | any |
| Q13 | New mission: if the chosen robot goes Offline while the form is open, the form warns but still submits. Block the submit instead? | any |
| Q14 | Mobile nav drawer visibly slides out when the viewport crosses 768 px (transition runs on the breakpoint change, since phase 6). Suppress the transition on media change? | 9 |
| Q15 | `.impeccable/design.json` is older than `DESIGN.md` (phase 7 added `dark-offline-surface`). Re-sync with `impeccable document`? | any |
| Q19 | ROLLER_MOVE needs a vendor `binCode` per step: add `binCode` to the contract or configure it? Until then the UI does not offer ROLLER_MOVE and the API rejects it with 400. | any |
| Q21 | Lab KUKA FM accepts missions but leaves jobs in status 20 with no robot assigned (all robots idle, battery 1 %, mileage 0, 2026-12-08). Lab / FM issue for the teacher. | – |
| Q22 | Mission detail steps and robot cards still show full node codes (`Labak-CHTN-27`); show map labels there too? | any |
| Q23 | Every installation numbers missions from `M-yyyy-0001`, but all installations (CD, dev stacks, other teams) share one KUKA FM where `missionCode` must be unique: a dispatch can be rejected, `jobQuery` can sync another installation's job, `missionCancel` can cancel another team's mission. Proposed: a per-installation code prefix (e.g. `KukaFm:MissionCodePrefix`), changes the §7/§8 code format. Until decided, do not run several stacks against the FM at once. | 9 |

### Decided
| # | Decision | Date |
|---|---|---|
| Nodes, MOVE, battery | Node picker: node labels come from configuration (`KukaFm:MapCode`, `KukaFm:FloorNumber`, `KukaFm:NodeLabels`) through `GET /api/nodes`, because KUKA FM has no API listing all map nodes; the UI shows the label and sends the full code. New mission type `MOVE` (vendor §7.1.1.5) for missions that only drive and wait (all steps `Wait`); RACK_MOVE needs the rack on its first node (vendor semantics, enforced by the lab FM since 2026-12-08) – the UI hints this, the API does not call `containerQuery`. Battery `batteryLevel` is percent (lab FM shows 1 % for `1.0`), clamped 0–100. | 2026-12-08 |
| Q16, Q19 (UI), Q20 | UI only, API contract unchanged: a 502 with ProblemDetails shows its `detail` and, for a failed dispatch, links the `Failed` mission via `missionId`; a 502/503/504 without a ProblemDetails body (nginx page) shows "API unavailable"; nginx unchanged. The New mission form offers only RACK_MOVE (`binCode` stays open as Q19). | 2026-11-27 |
| Q7 | CI and CD on the self-hosted Windows agent; automatic CD after CI on main; GitHub ruleset on `main` requires a PR and the `kuka-middleware-ci` check (verified 2026-11-26). | 2026-11-26 |
| Q1, Q3, Q11 | Phase 5 decisions, see "Phase 5 scope" below. | 2026-11-26 |
| Q8, Q18 | nginx supplies the web-ui key for the trusted localhost-only UI; explicit X-API-Key headers are forwarded unchanged. Anonymous 401s are technically logged; the audit schema stays unchanged. See §6. | 2026-11-04 |
| Seq | Serilog with compact JSON stdout plus Seq (`datalust/seq`, localhost-only UI, no login); supersedes Q6/Q17 "no additional log service". CD secrets as pipeline (secret) variables instead of a variable group (teacher style). | 2026-11-25 |
| Q6, Q17 | Structured JSON stdout logs, no additional log service; EF SQL command logging at Warning. *(Log service part superseded by Seq, 2026-11-25.)* | 2026-11-04 |
| Q4 | Backend tests xUnit + NSubstitute (plain `Assert`); frontend Vitest for composables and pure functions only. | 2026-10-21 |
| Q5 | Frontend state in composables (no Pinia); plain scoped CSS with tokens from `DESIGN.md` (no Tailwind, no UI library). | 2026-10-21 |
| Q2 | Real-time UI by **polling every 5 s** (no SignalR), as in the mockups. | 2026-10-21 |
| Q9 | Mission types `RACK_MOVE`, `ROLLER_MOVE`. Step = `nodeCode` (required) + action `Load` / `Unload` / `Wait`; at least 2 steps (KUKA FM rejects fewer, changed 2026-11-26). Priority 1–3 (1 high, 2 normal = default, 3 low). Robot optional (none = KUKA FM decides). `externalRef` optional. | 2026-10-21 |

### Phase 6 scope (user decision 2026-10-21)
Phase 6 is built **before** phase 5 (KUKA client, sync) and phase 8 (API keys, audit, Docker):
- **No KUKA FM call yet:** UC1 stores the mission as `Created` with its first history row; `submitMission`, the 502 path and `Submitted` come in phase 5. UC2's KUKA call (`cancelMission`) also comes in phase 5.
- **No auth and no audit yet:** all missions are attributed to one seeded `ApiClient` "web-ui" (role `Operator`, no usable key). API key checks (401) and `AuditLog` writes come in phase 8.
- Local development uses a locally installed PostgreSQL 18 (`kuka_middleware` database, connection string in user-secrets); Docker later. *(Superseded by the Docker scope, 2026-10-28.)*
- Acceptance criteria that depend on these parts are "later phase" in the plan and the review.
- Further phase 6 decisions:
  - **Q-E:** tab counts are computed on the client from one unfiltered list call; the API still supports `state`.
  - **Q-F:** priority default 2, also as DB default.
  - **Q-G:** extra filters, search and pagination from mockup 6.1 are out of scope.
  - **Q-H:** steps are reordered with keyboard-accessible move up / move down buttons.
  - **Q-I:** the robot field shows only "Automatic (KUKA FM decides)" until phase 7; the API already accepts and validates `robotId`.
  - **Q-J:** the header shows only the "Live · refresh 5 s" indicator; KUKA FM status, sync time and the operator avatar come in phases 5 and 8; the Audit log nav item is omitted.
  - **Q-K:** no upper limit on steps.
  - **Q-L:** the seeded client's `KeyHash` is a sentinel that can never match; real keys come in phase 8.

### Phase 7 scope (user decision 2026-10-28)
Phase 7 (UC6) is built **before** phase 5: there are no KUKA FM credentials yet, so the `robot` table is filled only by UC7 later.
- **Q-M:** no seed data for robots (no script, no seeder, no migration seed). Without UC7 the Robots screen shows its empty state.
- **Q-N:** the API derives each robot's current mission (newest non-final mission) for the "Mission" row of the card, linked to the mission detail.
- **Q-O:** robots are ordered by name, falling back to `kukaRobotId`, ascending.
- **Q-P:** cards show "updated X ago" from `updatedAt`; Offline cards show "last seen X ago" from `lastSeenAt` ("—" if null). The header sync chip still waits for phase 5 (Q-J).
- **Q-R:** the New mission robot field lists "Automatic (KUKA FM decides)" plus all robots with their state; Offline robots are disabled in the UI. The API rule stays "`robotId` must exist". Replaces Q-I.
- **Q-S:** the Robots screen follows mockup 6.5 fully: 4 stat tiles (Total / Available / Busy / Offline), search by name or KUKA ID, status filter, and a Cards / Table view toggle. Tiles, search and filter work on the client from one `GET /api/robots` call (as Q-E); the API has no query parameters.
- Robot states in the UI: Available, Busy, Offline (stat tiles: Total / Available / Busy / Offline).

### Phase 5 scope (user decision 2026-11-26, planner's recommendations accepted)
- **KUKA FM access:** reachable only through the school VPN (`https://kukafm.its.fei`, 147.175.126.137, self-signed cert CN=its.fei with SAN `*.its.fei`, valid to 2036). Containers resolve the host via compose `extra_hosts`; the public cert `docker/certs/kukafm.crt` is trusted in the api image.
- **Auth (Q1, option A, like the teacher's sample):** static access token from configuration `KukaFm:AccessToken`, sent as `Authorization: <token>` without a scheme, behind a token-provider interface. This is the method of the KUKA.AMR Fleet 2.15 manual ch. 4.7: the token is generated manually in the KUKA FM web UI and there is no API to issue or refresh it, so backlog 3.1 "cache / 401 → new token, retry at most once" is not applicable. A 401 is logged as an authentication error and the call fails (UC1/UC2 → 502, sync → next tick); the operator generates a new token in the KUKA FM UI and puts it into configuration. The token lives only in `docker/.env` and the secret pipeline variable. Observed 2026-11-26: `robotQuery` and `jobQuery` also answer without a token.
- **Mapping:** RACK_MOVE Load → `UP_CONTAINER`, Unload → `DOWN_CONTAINER`; Wait → step without container action, `passStrategy` AUTO with configured `waitingMillis`; `type` NODE_POINT; priority 1–3 sent unchanged. **ROLLER_MOVE** needs a vendor `binCode` per step that the API does not have → rejected with 400 until decided.
- **Codes:** vendor `missionCode` = our `MissionCode` (`M-yyyy-NNNN`); `requestId` new 32-hex GUID per call; `orgId` and cancel mode (`FORCE`) from configuration.
- **Job status → mission status:** 10 → stays `Submitted`; 20, 25, 50 → `InProgress`; 28 → `Cancelling`; 30, 35 → `Completed`; 31 → `Cancelled`; 60 → `Failed`. Unknown code or job not found → warning, status unchanged, `LastSyncedAt` set.
- **Robot status → state:** 3 → Available; 1, 4, 5, 6 → Busy; 2, 7 → Offline; unknown → warning, row unchanged. Robots missing from the response stay unchanged. `Name` stays null (no vendor field). `LastSeenAt` only when not Offline. Battery scale checked live (observed `1.0` on idle robots).
- **Sync (Q3):** both syncs run once at API start and then every 5 s; both intervals configurable. Dispatch does not wait for the first sync. A mission without a robot gets `RobotId` from jobQuery `robotId`.
- **Q11:** PostgreSQL `xmin` row version on `Mission`; cancel = check → `missionCancel` → save, a concurrency conflict → 409; sync skips conflicts and retries next tick.
- **502 on a failed dispatch** carries the extension field `missionId` of the `Failed` mission (§8 extension, approved).
- Wait steps use `KukaFm:WaitMillis` (default 5000 ms). `Created` stays cancellable (cancel then calls KUKA; an unknown mission → 502). Successful KUKA calls log at Debug, failures at Warning/Error.
- ROLLER_MOVE is still offered by the New mission form but rejected with 400 (open item Q19). *(Since 2026-11-27 the form offers only RACK_MOVE.)*
- **Live check 2026-11-26 (VPN, no token):** robot sync inserted 3 robots; mission M-2026-0039 (robot 1, 2 Wait steps at its node) went Created → Submitted → InProgress (job 20) → Cancelling → Cancelled (job 31); a 1-step mission was rejected by KUKA ("missionData length is less than 2") → Failed + 502 → minimum 2 steps. KUKA FM accepts all four calls without a token, so the token is optional everywhere.
- **Live check 2026-11-27 (VPN, with token from CD):** the deployed api has the 64-character token; robot and mission sync and M-2026-0042 (dispatch → InProgress → cancel → Cancelled) work with it. The lab KUKA FM answers `robotQuery` with 200 without a token, with a wrong token and with the right one, so a 401 cannot be provoked live; the 401 path is covered by unit tests.
- Review decisions: a cancel that hits a concurrency conflict caused only by a sync write is re-applied once (409 only if the status really changed); a dispatch whose second save loses to a cancel returns 201; Offline robots keep their last battery and node; battery values ≤ 1 are read as a fraction (vendor example `1`), larger ones as percent, clamped 0–100. *(Superseded 2026-12-08: battery is always percent; see Decided.)*
- Accepted edge case: if KUKA rejects a dispatch while a cancel wins the save race, the mission stays `Cancelling` without a KUKA job and sync warns every cycle (same as a legacy mission); close it manually if it ever happens.
- Legacy missions from before phase 5 that KUKA never knew (M-2026-0005, Cancelling) were closed manually as `Cancelled` in the local database (2026-11-26).
- Header KUKA FM / sync chip (Q-J) deferred to phase 9; no frontend change in phase 5.

### Docker scope (user decision 2026-10-28)
Backlog 4.1 is finished by running the compose stack on the dev PC (Docker Desktop is now installed):
- **Docker only:** the app runs only in Docker Compose. The local PostgreSQL + user-secrets + `dotnet run` + Vite dev server flow from phase 6 is dropped from the repo. Code changes are picked up by a manual `docker compose … up -d --build`.
- Builds, unit tests, lint, type check and `dotnet ef migrations add` stay on the host (they need no database).
- Web port 8080 (`WEB_PORT`); only `web` is published, PostgreSQL is reached with `docker compose exec postgres psql`.
- Q10 (non-root nginx, api healthcheck) and image names / tags for CD stay in phase 8; the nginx 502 wording is Q16. *(Decided 2026-11-27: the UI shows "API unavailable".)*
