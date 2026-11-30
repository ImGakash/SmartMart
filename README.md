# SmartMart: Distributed Omnichannel Retail System

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0-green.svg)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/db-PostgreSQL-336791.svg)](https://www.postgresql.org/)
[![Kafka](https://img.shields.io/badge/streaming-Apache_Kafka-231F20.svg)](https://kafka.apache.org/)

> **A production-grade, event-driven retail platform demonstrating zero-oversell guarantees, self-healing distributed pipelines, and real-time omnichannel inventory synchronization.**

## 🚀 Live Demo & Video
*   **Live Frontend:** [https://smart-mart-frontend-indol.vercel.app/]
*   **Live Backend Health:** [https://smartmart-2026.onrender.com/health]
*   **Demo Walkthrough:** [Insert Loom/YouTube Link Here] *(Recommended: Watch the 2-min race condition proof)*

---

## 🏗️ System Architecture

SmartMart is not just an e-commerce store; it is a distributed system built to handle the complexities of modern retail. It uses a **Transactional Outbox Pattern** to decouple order processing from downstream services (Notifications, Search), ensuring data consistency even during network failures or service crashes.

```mermaid
graph TD
    Client[React Frontend] -->|REST API| BE[Express Backend]
    BE -->|ACID Transaction| PG[(PostgreSQL)]
    PG -->|Outbox Rows| Relay[Outbox Relay]
    Relay -->|Publish| Kafka{Apache Kafka}
    Kafka -->|order-events| NC[Notification Consumer]
    Kafka -->|inventory-events| SC[Search Indexer]
    NC -->|Insert| PG
    SC -->|Upsert| OS[(OpenSearch)]
```

### Key Architectural Decisions
1.  **Source of Truth:** PostgreSQL serves as the single source of truth for inventory and orders.
2.  **Decoupled Durability:** The Transactional Outbox ensures that every committed order reliably triggers downstream events without blocking the user request.
3.  **At-Least-Once Delivery:** Implemented via Kafka consumers with idempotent side-effects (deduplication tables) to guarantee exactly-one customer notification and search update.
4.  **Omnichannel Sync:** Physical POS sales and Online Checkout share the same inventory ledger and event pipeline.

---

## ⚡ Engineering Highlights

### 1. Zero-Oversell Guarantee
Implemented atomic conditional updates in PostgreSQL to prevent race conditions during flash sales.
*   **Proof:** Automated test suite simulates 50 concurrent buyers for a single-stock item.
*   **Result:** Exactly 1 success, 49 rejections, 0 negative stock.

### 2. Self-Healing Event Pipeline
The Outbox Relay uses a **lease-based claiming mechanism**. If the relay crashes after publishing to Kafka but before marking the event as processed, the lease expires, and a running instance automatically reclaims and republishes the event.
*   **Chaos Testing:** Verified via injected faults where the relay "crashes" mid-flight, resulting in automatic recovery and zero duplicate notifications.

### 3. Idempotent Checkout
Prevents double-charging and duplicate orders using `ON CONFLICT` logic on unique idempotency keys provided by the frontend.

### 4. Real-Time Consistency
A dedicated "Control Tower" dashboard runs 10 SQL-based invariant checks (e.g., `baseline - sold = current_stock`) to mathematically prove system integrity at any moment.

---

## 🛠️ Tech Stack

| Category | Technology |
| :--- | :--- |
| **Frontend** | React, Vite, Tailwind CSS, SSE (Server-Sent Events) |
| **Backend** | Node.js, Express, PostgreSQL (pg) |
| **Streaming** | Apache Kafka (KafkaJS), Transactional Outbox Pattern |
| **Search** | OpenSearch (Fuzzy matching, City-aware filtering) |
| **Infrastructure** | Aiven Cloud (PG, Kafka, OS), Render, Vercel |
| **Testing** | Custom Concurrency Harness, Chaos Injection Scripts |

---

## 🧪 Verification & Testing

SmartMart includes a rigorous automated test suite (`backend/tests/db/`) that verifies distributed system properties:

*   **Test A/B:** Concurrency races (Stock 1 & 10) proving atomic isolation.
*   **Test C:** Multi-item rollback verification.
*   **Test F/G:** Notification deduplication and relay crash recovery.
*   **Test H:** Database constraint enforcement (FKs, Checks, Uniques).
*   **Test J:** End-to-end search sync latency (<2s).

**Run the full suite:**
```bash
cd backend
npm test
```

---

## 📂 Project Structure

```text
smartmart/
├── docs/
│   └── CONTRACT.md          # Frozen integration contract (v1.1)
├── shared/
│   └── products.json        # Single catalog source of truth (36 retail products)
├── backend/
│   ├── src/
│   │   ├── api/             # REST Routes, SSE Endpoints
│   │   ├── db/              # Repositories, Migrations, Seeders
│   │   ├── events/          # Kafka Producers, Consumers, Outbox Relay
│   │   └── search/          # OpenSearch Client & Indexing Logic
│   └── tests/               # Automated Acceptance Tests (A through J)
└── frontend/
    ├── src/
    │   ├── api/             # HTTP Client, SSE Subscriber, Mock Handler
    │   ├── components/      # Reusable UI, ProductImage, MetricCard, Shells
    │   ├── pages/           # Storefront, POS, Control Tower (X-Ray), Race Arena
    │   └── state/           # AppContext (role-based state, active customer/store)
    └── public/
        ├── placeholders/    # Offline-first SVG category assets
        └── products/        # High-res local product media (boAt Airdopes, etc.)
```

---

## 🚀 Getting Started

### Prerequisites
*   Node.js v18+
*   Aiven Account (or local Docker for PG/Kafka/OS)

### Local Development
1.  **Clone & Install:**
    ```bash
    git clone https://github.com/ImGakash/SmartMart.git
    cd SmartMart/backend && npm install
    cd ../frontend && npm install
    ```
2.  **Environment Setup:**
    Copy `.env.example` to `.env` in the backend folder and fill in your Aiven credentials.
3.  **Start Services:**
    ```bash
    # Terminal 1: Backend
    cd backend && node src/index.js
    
    # Terminal 2: Frontend
    cd frontend && npm run dev
    ```
4.  **Seed Data:**
    The backend will automatically seed 36 products, 6 stores, and 60 customers on first run.

---

## 👤 Author
**Akash G**  
[GitHub](https://github.com/ImGakash) | [LinkedIn](https://www.linkedin.com/in/imgakash/)
