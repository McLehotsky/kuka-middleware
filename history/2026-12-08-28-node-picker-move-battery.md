---
title: Node picker, MOVE missions and battery in percent
date: 2026-12-08
phase: 9
backlog: ["1.1 UC1 – Zadať misiu", "[BE] Endpoint POST /api/missions + validácia vstupu", "[FE] Obrazovka Nová misia (mockup 6.2)", "[TEST] Unit testy zadania misie", "3.2 UC7 – Synchronizovať stav robotov", "[TEST] Unit testy synchronizácie robotov"]
agents: [planner, backend-expert, frontend-expert, reviewer, main session]
pr: 26
pr_url: https://github.com/McLehotsky/kuka-middleware/pull/26
---

# Node picker, MOVE missions and battery in percent

## Why

Findings of the user and the main session on 2026-12-08 (school VPN, KUKA FM UI and API):
- Operators typed map labels (`27`), but KUKA FM needs the node UUID `Labak-CHTN-27` → "No such node in the graph.[27]".
- The lab FM now rejects every `RACK_MOVE` whose first node has no rack ("no container in start node", code 100001), even with only Wait steps; vendor API ch. 7.1.1.1 defines sequence 1 as the rack's start node. Vendor type `MOVE` (ch. 7.1.1.5) is the one for "robot only drives".
- KUKA FM shows battery 1 % for `batteryLevel` 1.0; we showed 100 % (fraction rule from phase 5).
- KUKA FM has no API listing all map nodes: `areaQuery` returns an empty list in the lab, `areaNodesQuery` needs area codes, `queryRobByNodeUuidOrForeignCode` answers the same for existing and unknown nodes, other guesses return 404.

The user approved the planner's plan with the recommended answers on 2026-12-08.

## What changed

**main session**
- `.claude/system-definition.md`: §7 `mission_type` adds `MOVE`; §8 `GET /api/nodes` + `NodeOption`, MOVE rule (all steps `Wait`); §11 `KukaFm:MapCode`, `KukaFm:FloorNumber`, `KukaFm:NodeLabels`; §14 decision "Nodes, MOVE, battery" (old battery rule superseded), open items Q21 (lab FM assigns no robot), Q22 (labels elsewhere), Q23 (missionCode collision).
- `documentation/wiki.md` §5, §6.2, §9.2 (MOVE, RACK_MOVE start rule, node codes, live test 8. 12.), §9.3, §9.8 row 3.2, §9.9; `documentation/backlog.md` row 3.2.
- History note, `history/README.md`, `implementation.md`.

**backend-expert**
- `Sync/RobotSync.cs`: `batteryLevel` always percent, clamped 0–100.
- `Missions/MissionValidation.cs`: `MOVE` accepted (case-sensitive), every step must be `Wait` (`steps[i].action`).
- `Kuka/KukaFmOptions.cs`: `MapCode`, `FloorNumber`, `NodeLabels`, `NodeCode(label)`; startup validation (map/floor required with labels, no blank or duplicate label, code ≤ 64).
- `Missions/NodeEndpoints.cs` (new) + `Program.cs`: `GET /api/nodes` from configuration only.
- `appsettings.json`: map `Labak`, floor `CHTN`, labels 11–15, 20–30, 32, 33, 36, 37 (map read in the KUKA FM UI, confirmed by the user's map screenshot).
- Tests: battery theory, MOVE validation and request body, options rules, nodes endpoint, 401 and no audit for `/api/nodes`.

**frontend-expert**
- `src/api/types.ts`, `src/api/nodes.ts` (new).
- `features/missions/missionForm.ts` (+ tests): `MOVE` default and first, `actionsFor`, `newStep`, `stepsForType`, `nodeLabel`, MOVE validation, empty-node message.
- `features/missions/MissionNewView.vue`: node `<select>` (label shown, code sent), loading / error with Retry / empty states in one status line, type hint, labels in the Summary route, keyboard focus after Retry.
- `PRODUCT.md`: mission types and node picker.

## Decisions

- Node list from configuration (no vendor API); the API does not reject codes outside the list; no free-text fallback in the UI.
- `MOVE` steps are Wait only and use `KukaFm:WaitMillis`; RACK_MOVE keeps its rules, the UI hints "Step 1 must be the node where the rack stands (action Load)"; no `containerQuery` before dispatch (would call KUKA FM during validation).
- Switching from MOVE back to RACK_MOVE keeps the Wait actions (still valid); the hint guides the operator.
- The node list is changed in `appsettings.json` (environment variables cannot shorten a configured list); no compose override.
- A request already in flight when the api container stops stays "Loading nodes…" until nginx's proxy timeout (~60 s) – accepted.

## Review

Reviewer verdict: **approve**. All criteria of 1.1 UC1 and 3.2 UC7 met (unit tests and live check). Minor findings, all fixed: duplicated lab defaults in `KukaFmOptions` and their trivial test (backend-expert); focus lost after Retry, error-summary link to a disabled select, unreachable node-length check (frontend-expert). Major finding outside this diff, recorded as Q23: missionCode collisions between installations on the shared KUKA FM (user decision needed).

## Out of scope / open items

- Q21: the lab FM accepts missions but assigns no robot (battery 1 %, mileage 0) – for the teacher.
- Q22: mission detail and robot cards still show full node codes.
- Q23: per-installation mission code prefix.
- Q19 `binCode`, Q10, Q12–Q15 unchanged.
- Azure DevOps wiki: §5, §6.2, §9.2, §9.3, §9.8, §9.9 to paste.

## Verification

- Backend (SDK 10.0.402 container): build 0 warnings; `dotnet test` 348/348 (18 new cases failed first); `has-pending-model-changes` none; no vulnerable packages.
- Frontend: typecheck, lint clean; `npm run test` 122/122 (new tests failed first); build OK; `npm audit` 0 vulnerabilities.
- `docker compose -f docker/docker-compose.yml config --quiet` OK.
- Dev stack `-p kuka-middleware-dev` (8082, fresh DB; CD stack untouched), school VPN, 2026-12-08:
  - `GET /api/nodes` 200 with 20 nodes; wrong key 401. Robots page: all 7 robots 1 %.
  - MOVE with a Load step → 400 `steps[0].action`.
  - UI: MOVE default with hint, node options `11`…`37` with values `Labak-CHTN-*`, Summary `36 → 28`; MOVE for robot 4 → `Submitted`; KUKA job then 31 with `robotId` null → `Cancelled` (Q21).
  - RACK_MOVE Load@15 (rack `STU_Rack2`) → Unload@25 accepted, job 20 without robot, cancelled → `Cancelled` (31); RACK_MOVE Load@27 → 502 "KUKA FM rejected the request (code 100010): No available container on target node."
  - 375 px light: no horizontal overflow. API stopped: "The node list could not be loaded." + Retry; after restart Retry (keyboard) loads 21 options and focuses step 1's node select.
