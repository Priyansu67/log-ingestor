# Log Ingestor & Query Interface

Node.js + Express service that **ingests structured logs over HTTP** (high throughput via buffering + Elasticsearch bulk API) and exposes a **JWT-protected web dashboard** for search, filters, stats, and regex/date-range queries. The server still runs **Socket.IO** and emits `new-log` on ingest for custom clients; the bundled UI does not include a live feed panel.

Designed to match a typical **take-home assignment**: port **3000**, JSON log shape, scalable ingest, fast query, bonus features (date range, regex, combined filters, real-time capability via Socket.IO, RBAC).

---

## Table of contents

1. [Quick start](#quick-start)  
2. [How this maps to the assignment](#how-this-maps-to-the-assignment)  
3. [Architecture](#architecture)  
4. [Repository layout](#repository-layout)  
5. [Environment variables](#environment-variables)  
6. [Log document format](#log-document-format)  
7. [Ingestion design (throughput)](#ingestion-design-throughput)  
8. [Search & Elasticsearch](#search--elasticsearch)  
9. [Authentication & authorization](#authentication--authorization)  
10. [HTTP API reference](#http-api-reference)  
11. [Web UI behavior](#web-ui-behavior)  
12. [Operations: health & graceful shutdown](#operations-health--graceful-shutdown)  
13. [Sample data](#sample-data)  
14. [Elasticsearch setup (macOS / Windows / Docker)](#elasticsearch-setup-macos--windows--docker)

---

## Quick start

### Prerequisites

| Requirement | Notes |
|-------------|--------|
| **Node.js** v18+ | [nodejs.org](https://nodejs.org/) |
| **Elasticsearch** 8.x | Reachable at `ELASTICSEARCH_URL` (default `http://localhost:9200`) |

```bash
cd log-ingestor
npm install
cp .env.example .env   # Windows: Copy-Item .env.example .env
npm start
```

Open **http://localhost:3000** — you will be prompted to **sign in** before search/stats (see [Authentication](#authentication--authorization)).

**Windows (PowerShell)** copy: `Copy-Item .env.example .env`

---

## How this maps to the assignment

| Assignment expectation | Implementation |
|------------------------|----------------|
| HTTP ingest, default port **3000** | `POST /logs` on `process.env.PORT \|\| 3000` |
| Structured JSON log format | Validated in `src/validation/logDocument.js` |
| High volume / avoid write bottlenecks | In-memory **bulk buffer** → periodic + size flush to ES (`src/services/logService.js`) |
| Efficient storage + fast query | Elasticsearch 8.x + explicit index mapping (`src/config/elasticsearch.js`) |
| Full-text search + filters (level, message, resourceId, timestamp, traceId, spanId, commit, `metadata.parentResourceId`) | `GET /logs/search` query params + UI (`src/services/searchService.js`, `public/index.html`) |
| **Bonus:** date range | `timestampFrom` / `timestampTo` |
| **Bonus:** regex | `regex` (Lucene regexp syntax; invalid patterns return `400`) |
| **Bonus:** combine filters | Single `bool` query (`must` + `filter`) |
| **Bonus:** real-time | Socket.IO `new-log` emitted on ingest (optional external subscriber) |
| **Bonus:** role-based **query** access | **JWT required** for `GET /logs/search` and `GET /logs/stats`; roles `admin` / `viewer` |
| Population script can push logs without user login | **`POST /logs` stays open** (no JWT) |

---

## Architecture

```mermaid
flowchart TB
  subgraph clients [Clients]
    Script[Load script / curl]
    Browser[Browser dashboard]
  end

  subgraph node [Node.js :3000]
    Express[Express]
    Ingest[POST /logs + POST /logs/batch]
    Query[GET /logs/search + /stats]
    Auth[POST /auth/login]
    Buffer[logService buffer]
    IO[Socket.IO]
  end

  ES[(Elasticsearch)]

  Script -->|POST /logs| Express
  Browser -->|JWT + fetch| Express
  Browser --> IO
  Express --> Ingest --> Buffer -->|bulk| ES
  Express --> Query --> ES
  Express --> Auth
  Ingest --> IO
```

---

## Repository layout

| Path | Purpose |
|------|---------|
| `server.js` | HTTP server, Socket.IO, middleware order, **graceful shutdown** + buffer flush, global error handler |
| `src/config/elasticsearch.js` | ES client, index template, `initIndex()`, `pingCluster()` |
| `src/config/secrets.js` | Single `JWT_SECRET` source for sign + verify |
| `src/constants/logConstants.js` | Required fields, levels, batch cap, **allowlisted sort fields**, query roles |
| `src/validation/logDocument.js` | Pure validation → canonical document for storage |
| `src/services/logService.js` | Bulk buffering, `flushBuffer()`, `addLog()` |
| `src/services/searchService.js` | ES query builder, sort allowlist, `SearchValidationError` |
| `src/routes/ingest.js` | `POST /logs` (open), `POST /logs/batch` (admin) |
| `src/routes/query.js` | `GET /logs/search`, `GET /logs/stats` (JWT + viewer/admin) |
| `src/routes/authRoutes.js` | Login + `/auth/me` |
| `src/middleware/auth.js` | `verifyToken`, `requireRole`, `requireAnyRole` (query interface) |
| `src/middleware/rateLimiter.js` | Separate limits for ingest vs query routes |
| `src/socket/realtime.js` | Socket connection logging + `subscribe-filters` hook |
| `src/utils/asyncHandler.js` | Express async wrapper → `next(err)` |
| `public/index.html` | Single-file UI: filters, stats, table, modals, admin upload |
| `examples/sample-logs.json` | Example batch file for admin upload |

---

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | HTTP listen port |
| `ELASTICSEARCH_URL` | `http://localhost:9200` | ES node URL |
| `ELASTICSEARCH_INDEX` | `logs` | Index name |
| `JWT_SECRET` | `changeme` | **Change in production** |
| `JWT_EXPIRES_IN` | `24h` | JWT expiry |
| `BULK_FLUSH_INTERVAL_MS` | `500` | Max time before buffer flush |
| `BULK_FLUSH_SIZE` | `100` | Flush when buffer reaches this many docs |

Copy `.env.example` → `.env` and adjust.

---

## Log document format

Ingest bodies must include:

```json
{
  "level": "error",
  "message": "Failed to connect to DB",
  "resourceId": "server-1234",
  "timestamp": "2023-09-15T08:00:00Z",
  "traceId": "abc-xyz-123",
  "spanId": "span-456",
  "commit": "5e5342f",
  "metadata": { "parentResourceId": "server-0987" }
}
```

- `level` must be one of: `error`, `warn`, `info`, `debug`, `trace`, `fatal` (normalized to lowercase).  
- `metadata.parentResourceId` is optional (stored as `null` if omitted).  
- Each accepted log gets a server-generated `id` (UUID) and `ingestedAt` (ISO timestamp).

---

## Ingestion design (throughput)

1. **`POST /logs`** validates the body and pushes a document into an **in-memory array**.  
2. **`flushBuffer()`** runs when:
   - buffer size ≥ `BULK_FLUSH_SIZE`, or  
   - a timer fires every `BULK_FLUSH_INTERVAL_MS`  
3. Flush uses Elasticsearch **`bulk`** with `refresh: false` for fewer refreshes under load.  
4. On flush failure, documents are **prepended back** to the buffer (best-effort retry).  
5. **Graceful shutdown** (`SIGINT` / `SIGTERM` in `server.js`) calls `flushBuffer()` before exiting (process handlers were removed from `logService.js` to avoid competing `process.exit` calls).

---

## Search & Elasticsearch

- Index mapping uses **`keyword`** for exact filters and **`text`** (+ standard analyzer) on `message` for full-text.  
- **`q`**: `match` with **fuzziness** (good for “Failed to connect” style queries).  
- **`message`**: separate **`match`** with `operator: "and"` so all analyzed terms must appear (stricter “contains these words”).  
- **`regex`**: Elasticsearch `regexp` on `message` (Lucene syntax, not full PCRE). Invalid JS regex or ES errors surface as **`400`** with a clear message.  
- **`sortField`** is **allowlisted** (`timestamp`, `ingestedAt`, `level`, `resourceId`, `traceId`, `spanId`, `commit`, `message`) to avoid arbitrary field injection into the sort clause.

---

## Authentication & authorization

| Role | Query UI (`/logs/search`, `/logs/stats`) | `POST /logs/batch` / dashboard upload |
|------|------------------------------------------|----------------------------------------|
| *(none)* | Denied (`401` / `403`) | N/A |
| **viewer** | Allowed | No |
| **admin** | Allowed | Yes |

- Tokens: `Authorization: Bearer <jwt>`  
- Secret: `src/config/secrets.js` + `src/middleware/auth.js` (verify) and `src/routes/authRoutes.js` (sign) stay in sync.

**Default users** (in-memory; replace with a real user store in production):

- `admin` / `admin123`  
- `viewer` / `viewer123`  

---

## HTTP API reference

### `POST /logs` (open — for scripts)

Accepts one log JSON. **202** `{ "status": "accepted", "id": "<uuid>" }`  
Rate limit: see `ingestLimiter` (`src/middleware/rateLimiter.js`).

### `POST /logs/batch` (admin JWT)

Body: JSON array **or** `{ "logs": [ ... ] }`. Max **5000** per request.  
**202** `{ accepted, failed, ids, errors? }`

### `GET /logs/search` (viewer or admin JWT)

| Query param | Description |
|-------------|-------------|
| `q` | Full-text (fuzzy) on `message` |
| `message` | All terms must match (`match` AND) |
| `level` | Exact level |
| `resourceId`, `traceId`, `spanId`, `commit` | Exact keyword match |
| `parentResourceId` | `metadata.parentResourceId` |
| `timestampFrom`, `timestampTo` | ISO range on `timestamp` |
| `regex` | Regexp on `message` |
| `page`, `pageSize` | Pagination (`pageSize` max 200) |
| `sortField`, `sortOrder` | `asc` / `desc`; field allowlisted |

### `GET /logs/stats` (viewer or admin JWT)

Aggregations: counts by `level`, hourly histogram on `timestamp`.

### `POST /auth/login`

Body: `{ "username", "password" }` → `{ token, role, username }`

### `GET /auth/me` (Bearer)

→ `{ username, role }`

### `GET /health`

**200** if Elasticsearch `ping` succeeds; **503** if ES is unreachable (`elasticsearch: "unreachable"`).

---

## Web UI behavior

- **Unauthenticated:** dashboard is visible; **search/stats** run only after **Login** (API still requires JWT). Ingest can be done via `curl`/scripts without logging in.  
- **Authenticated:** stats, search, filters, pagination, column sort, log JSON modal, debounced search input.  
- **Regex mode:** toggles interpretation of the main search box as `regex` query param.  
- **Message filter:** second field maps to `message` (AND match).  
- **Admin:** “Upload logs” → `POST /logs/batch`.  
- **401/403** on API calls → logout + login modal.

---

## Operations: health & graceful shutdown

- **`GET /health`**: app up + ES ping.  
- **SIGINT / SIGTERM**: flush buffered logs, then close HTTP server (10s force exit fallback).

---

## Sample data

See **`examples/sample-logs.json`** — use with admin **Upload logs** or wrap as `{ "logs": [ ... ] }` for `POST /logs/batch`.

---

## Elasticsearch setup (macOS / Windows / Docker)

### Docker (recommended)

```bash
docker run -d --name elasticsearch \
  -p 9200:9200 \
  -e "discovery.type=single-node" \
  -e "xpack.security.enabled=false" \
  docker.elastic.co/elasticsearch/elasticsearch:8.10.0
```

**Windows (PowerShell), one line:**

```powershell
docker run -d --name elasticsearch -p 9200:9200 -e "discovery.type=single-node" -e "xpack.security.enabled=false" docker.elastic.co/elasticsearch/elasticsearch:8.10.0
```

**Docker Desktop on Windows:** if you see `dockerDesktopLinuxEngine: The system cannot find the file specified`, start **Docker Desktop** and wait until it is running, then `docker version`.

### macOS (Homebrew)

```bash
brew install elastic/tap/elasticsearch-full
brew services start elasticsearch-full
```

### Without Docker (Windows)

Use the official **ZIP** install or run ES in **WSL2** / a VM. The app only requires something listening at **`http://localhost:9200`** unless you change `ELASTICSEARCH_URL`.

### Verify cluster

```bash
curl http://localhost:9200
```

**PowerShell:** `Invoke-RestMethod http://localhost:9200`

---

## Testing ingest (no JWT)

```bash
curl -X POST http://localhost:3000/logs \
  -H "Content-Type: application/json" \
  -d '{
    "level": "error",
    "message": "Failed to connect to DB",
    "resourceId": "server-1234",
    "timestamp": "2023-09-15T08:00:00Z",
    "traceId": "abc-xyz-123",
    "spanId": "span-456",
    "commit": "5e5342f",
    "metadata": { "parentResourceId": "server-0987" }
  }'
```

## Testing search (JWT)

1. Login: `POST /auth/login` with `admin` / `admin123`.  
2. `GET http://localhost:3000/logs/search?level=error` with header `Authorization: Bearer <token>`.

---

## Development notes

- **`npm run dev`**: `nodemon server.js`  
- **Production:** set `NODE_ENV=production` and a strong `JWT_SECRET`.  
- **Extending:** swap in Redis/queue for the buffer, add index lifecycle policies, or put users in a database — hooks are separated (`validation`, `services`, `routes`).
