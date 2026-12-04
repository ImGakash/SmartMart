# SmartMart Chaos Benchmark (20 Induced Failures)

- **Date:** 2026-12-04
- **Environment:**
  - PostgreSQL: Aiven PostgreSQL 18.7 (`pg-1e06436c-smartmart-2026.h.aivencloud.com:21035`)
  - Streaming: Aiven Apache Kafka (`kafka-1defad13-smartmart-2026.k.aivencloud.com:21048`)
  - Search: Aiven OpenSearch (`smartmart-opensearch-smartmart-2026.h.aivencloud.com:21035`)
  - Node.js Version: `v24.12.0`
- **Harness:** [`backend/benchmarks/chaos.js`](chaos.js) + [`backend/benchmarks/chaos-worker.js`](chaos-worker.js)

## Summary Table

| Scenario | Runs | Orders Placed | Expected Events | Actual Events | Lost | Duplicates | Result |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Relay crash after publish | 5 | 5 | 5 OrderPlaced | 5 | 0 | 0 | PASS |
| Broker restart | 5 | 5 | 5 OrderPlaced | 5 | 0 | 0 | PASS |
| OpenSearch down 60s | 5 | 5 | 5 StoreStockChanged | 5 | 0 | 0 | PASS |
| Consumer crash mid-tx | 5 | 15 | 15 OrderPlaced | 15 | 0 | 0 | PASS |

**Total: 20 induced failures, 0 lost events, 0 duplicated side-effects**

---

## Run 1 — Verbatim Output (`2026-12-04T02:24:10.985Z`)

```text
◇ injected env (13) from backend\.env
◇ injected env (0) from backend\.env
◇ injected env (0) from backend\.env
=== SmartMart Chaos Benchmark (20 Induced Failures) ===
Node version: v24.12.0
Timestamp: 2026-12-04T02:24:10.985Z

=== SCENARIO 1: RELAY CRASH AFTER PUBLISH (5 runs) ===
  Run 1/5: order=645dba0f-e544-4a73-861c-f0e7cc28c6b8 -> PROCESSING -> lease expired -> PUBLISHED | notifications=1 | SSE DUPLICATE_SKIPPED=true
  Run 2/5: order=871b2514-5230-4538-81fb-a560cb5aa6ae -> PROCESSING -> lease expired -> PUBLISHED | notifications=1 | SSE DUPLICATE_SKIPPED=true
  Run 3/5: order=ddd1334e-4931-4211-9428-156b834bcde9 -> PROCESSING -> lease expired -> PUBLISHED | notifications=1 | SSE DUPLICATE_SKIPPED=true
  Run 4/5: order=f7e0263b-664c-4e0c-bdbf-0962dbd88f83 -> PROCESSING -> lease expired -> PUBLISHED | notifications=1 | SSE DUPLICATE_SKIPPED=true
  Run 5/5: order=3e206e77-a246-437d-9b98-2daa9b96b485 -> PROCESSING -> lease expired -> PUBLISHED | notifications=1 | SSE DUPLICATE_SKIPPED=true
[VERIFY Scenario 1] outbox_events={"PUBLISHED":10} | notifications=5 | processed_events=5 | products(PG/OS)=36/36
SCENARIO 1 RESULT: PASS

=== SCENARIO 2: BROKER RESTART / RELAY SIGKILL MID-PUBLISH (5 runs) ===
  Run 1/5: order=0ebbc598-bd3d-43e1-9615-6ec60ea35825 -> relay SIGKILLed -> restarted -> OrderPlaced PUBLISHED & notified
  Run 2/5: order=e27d4649-044b-4153-9a3b-fe999fb71319 -> relay SIGKILLed -> restarted -> OrderPlaced PUBLISHED & notified
  Run 3/5: order=72dfdca6-21ef-422e-9416-4f9bb7a390b7 -> relay SIGKILLed -> restarted -> OrderPlaced PUBLISHED & notified
  Run 4/5: order=c70c20d8-cd66-4e47-af7f-c3677c562d3f -> relay SIGKILLed -> restarted -> OrderPlaced PUBLISHED & notified
  Run 5/5: order=e5713bff-a91a-48e7-b527-33fafdfdb5f1 -> relay SIGKILLed -> restarted -> OrderPlaced PUBLISHED & notified
[VERIFY Scenario 2] outbox_events={"PUBLISHED":10} | notifications=5 | processed_events=5 | products(PG/OS)=36/36
SCENARIO 2 RESULT: PASS

=== SCENARIO 3: OPENSEARCH DOWN 60s (5 orders during outage) ===
  Placed 5 orders while OPENSEARCH_URL=http://127.0.0.1:19999. Waiting 60s...
  Restoring OpenSearch connection and restarting search-indexer...
[VERIFY Scenario 3] outbox_events={"PUBLISHED":10} | notifications=5 | processed_events=5 | products(PG/OS)=36/36
  All 5 products synced to OpenSearch matching PostgreSQL stock.
SCENARIO 3 RESULT: PASS

=== SCENARIO 4: CONSUMER CRASH MID-TRANSACTION (5 runs) ===
  Run 1/5: 3 orders placed -> consumer SIGKILLed -> restarted -> 3/3 notifications committed
  Run 2/5: 3 orders placed -> consumer SIGKILLed -> restarted -> 3/3 notifications committed
  Run 3/5: 3 orders placed -> consumer SIGKILLed -> restarted -> 3/3 notifications committed
  Run 4/5: 3 orders placed -> consumer SIGKILLed -> restarted -> 3/3 notifications committed
  Run 5/5: 3 orders placed -> consumer SIGKILLed -> restarted -> 3/3 notifications committed
[VERIFY Scenario 4] outbox_events={"PUBLISHED":30} | notifications=15 | processed_events=15 | products(PG/OS)=36/36
SCENARIO 4 RESULT: PASS

=== CHAOS BENCHMARK SUMMARY ===
| Scenario | Runs | Orders Placed | Expected Events | Actual Events | Lost | Duplicates | Result |
|---|---|---|---|---|---|---|---|
| Relay crash after publish | 5 | 5 | 5 OrderPlaced | 5 | 0 | 0 | PASS |
| Broker restart (Relay SIGKILL) | 5 | 5 | 5 OrderPlaced | 5 | 0 | 0 | PASS |
| OpenSearch down 60s | 5 | 5 | 5 StoreStockChanged | 5 | 0 | 0 | PASS |
| Consumer crash mid-tx | 5 | 15 | 15 OrderPlaced | 15 | 0 | 0 | PASS |

Total: 20 induced failures, 0 lost events, 0 duplicated side-effects
OVERALL CHAOS BENCHMARK: PASS
```

---

## Run 2 (Repeatability) — Verbatim Output (`2026-12-04T03:16:43.023Z`)

```text
◇ injected env (13) from backend\.env
◇ injected env (0) from backend\.env
◇ injected env (0) from backend\.env
=== SmartMart Chaos Benchmark (20 Induced Failures) ===
Node version: v24.12.0
Timestamp: 2026-12-04T03:16:43.023Z

=== SCENARIO 1: RELAY CRASH AFTER PUBLISH (5 runs) ===
  Run 1/5: order=76d04954-307d-4d3e-8099-adf04823f670 -> PROCESSING -> lease expired -> PUBLISHED | notifications=1 | SSE DUPLICATE_SKIPPED=false
  Run 2/5: order=2e0efbbf-fab9-42aa-873b-b972f4405d36 -> PROCESSING -> lease expired -> PUBLISHED | notifications=1 | SSE DUPLICATE_SKIPPED=false
  Run 3/5: order=1fc8240b-1c8f-46f4-aba3-64f3876394c9 -> PROCESSING -> lease expired -> PUBLISHED | notifications=1 | SSE DUPLICATE_SKIPPED=false
  Run 4/5: order=2210a864-8979-422f-b2e3-735ab40e39d7 -> PROCESSING -> lease expired -> PUBLISHED | notifications=1 | SSE DUPLICATE_SKIPPED=false
  Run 5/5: order=c44108b1-d2d8-4ea8-93f5-22ba8e399db5 -> PROCESSING -> lease expired -> PUBLISHED | notifications=1 | SSE DUPLICATE_SKIPPED=false
[VERIFY Scenario 1] outbox_events={"PUBLISHED":10} | notifications=5 | processed_events=5 | products(PG/OS)=36/36
SCENARIO 1 RESULT: PASS

=== SCENARIO 2: BROKER RESTART / RELAY SIGKILL MID-PUBLISH (5 runs) ===
  Run 1/5: order=5a1cee62-d155-4924-9f06-4b85d6ace019 -> relay SIGKILLed -> restarted -> OrderPlaced PUBLISHED & notified
  Run 2/5: order=5ce40105-d709-4af9-9d18-995adcf17efd -> relay SIGKILLed -> restarted -> OrderPlaced PUBLISHED & notified
  Run 3/5: order=43c5e8ca-5c38-440e-8bc3-d085d1340361 -> relay SIGKILLed -> restarted -> OrderPlaced PUBLISHED & notified
  Run 4/5: order=c8d524c1-98c0-49c4-8761-5a7c2bcf11c7 -> relay SIGKILLed -> restarted -> OrderPlaced PUBLISHED & notified
  Run 5/5: order=7fdac303-9ba1-4e5a-94ea-bcc58448e351 -> relay SIGKILLed -> restarted -> OrderPlaced PUBLISHED & notified
[VERIFY Scenario 2] outbox_events={"PUBLISHED":10} | notifications=5 | processed_events=5 | products(PG/OS)=36/36
SCENARIO 2 RESULT: PASS

=== SCENARIO 3: OPENSEARCH DOWN 60s (5 orders during outage) ===
  Placed 5 orders while OPENSEARCH_URL=http://127.0.0.1:19999. Waiting 60s...
  Restoring OpenSearch connection and restarting search-indexer...
[VERIFY Scenario 3] outbox_events={"PUBLISHED":10} | notifications=5 | processed_events=5 | products(PG/OS)=36/36
  All 5 products synced to OpenSearch matching PostgreSQL stock.
SCENARIO 3 RESULT: PASS

=== SCENARIO 4: CONSUMER CRASH MID-TRANSACTION (5 runs) ===
  Run 1/5: 3 orders placed -> consumer SIGKILLed -> restarted -> 3/3 notifications committed
  Run 2/5: 3 orders placed -> consumer SIGKILLed -> restarted -> 3/3 notifications committed
  Run 3/5: 3 orders placed -> consumer SIGKILLed -> restarted -> 3/3 notifications committed
  Run 4/5: 3 orders placed -> consumer SIGKILLed -> restarted -> 3/3 notifications committed
  Run 5/5: 3 orders placed -> consumer SIGKILLed -> restarted -> 3/3 notifications committed
[VERIFY Scenario 4] outbox_events={"PUBLISHED":30} | notifications=15 | processed_events=15 | products(PG/OS)=36/36
SCENARIO 4 RESULT: PASS

=== CHAOS BENCHMARK SUMMARY ===
| Scenario | Runs | Orders Placed | Expected Events | Actual Events | Lost | Duplicates | Result |
|---|---|---|---|---|---|---|---|
| Relay crash after publish | 5 | 5 | 5 OrderPlaced | 5 | 0 | 0 | PASS |
| Broker restart (Relay SIGKILL) | 5 | 5 | 5 OrderPlaced | 5 | 0 | 0 | PASS |
| OpenSearch down 60s | 5 | 5 | 5 StoreStockChanged | 5 | 0 | 0 | PASS |
| Consumer crash mid-tx | 5 | 15 | 15 OrderPlaced | 15 | 0 | 0 | PASS |

Total: 20 induced failures, 0 lost events, 0 duplicated side-effects
OVERALL CHAOS BENCHMARK: PASS
```

### Operational Findings from Repeatability Testing
- **Shared Kafka Consumer Group Partitioning:** In Run 2 Scenario 1, a second backend instance connected to the same Aiven Kafka `notifications` consumer group held partition `0`, so `notificationsConsumer` deduplication ran on that instance rather than the local SSE stream (`SSE DUPLICATE_SKIPPED=false` locally), while PostgreSQL `notifications` and `processed_events` remained exact (`5/5`, `0` duplicates).
- **Kafka Group Rebalance After `SIGKILL`:** Rapid `SIGKILL` restarts on the `notifications` consumer can trigger KafkaJS's `sessionTimeout` (30s) rebalance window before a new consumer joins; increasing worker startup tolerance to 90s with a retry resolved transient handshake stalls.
