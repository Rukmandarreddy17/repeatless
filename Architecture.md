# Architecture & Design Document — Gmail Intelligence Platform

This document details the system architecture, database schemas, AI design decisions, Gmail API sync strategy, and key trade-offs of the Gmail Intelligence Platform.

---

## 1. System Architecture

The application is built on a decoupled, double-tier monorepo architecture:

```
                  +-----------------------------------+
                  |        Vite + React App           |
                  |     (Vanilla CSS Dashboard)       |
                  +-----------------+-----------------+
                                    |
                                    | HTTPS Rest APIs / OAuth Redirection
                                    v
                  +-----------------+-----------------+
                  |      Node.js + Express Server     |
                  +--------+--------+--------+--------+
                           |        |        |
    Database Operations /  |        |        | AI APIs (Gemini Client)
    Vector Cosine Match    |        |        |
                           v        |        v
     +-----------------------+      |      +-----------------------+
     |   Supabase Database   |      |      |   Google Gemini API   |
     | (PostgreSQL + vector) |      |      | (Summaries, Embed, RAG|
     +-----------------------+      |      +-----------------------+
                                    | Gmail OAuth &
                                    | Sync REST API
                                    v
                       +------------+------------+
                       |     Google Gmail API    |
                       +-------------------------+
                                    |
                                    | Categorization Tasks
                                    v
                       +------------+------------+
                       |     NVIDIA NIM API      |
                       |  (Llama 3.1 8B Instruct)|
                       +-------------------------+
```

### Component Details
- **Frontend Layer**: React + Vite SPA using modern CSS custom properties for rich dark aesthetics, responsiveness, and glassmorphic card layouts. Interacts directly with the backend server via REST APIs.
- **Backend Layer**: Express Server acting as the system coordinator. It handles OAuth token verification, implements rate-limited batches to request Gmail data, chunks text, and triggers AI services.
- **Supabase Database**: Relational database storing user metadata, credentials, email messages, threads, and high-dimensional vector embeddings (`vector(768)`). It processes vector similarity searches via custom SQL functions.
- **Google Gemini API**: Serves as the primary AI engine, generating single-email summaries, chronological thread-level summaries, text embeddings, and synthesizing RAG responses.
- **NVIDIA NIM API**: Serves as the secondary AI model (running Llama 3.1 8B Instruct) dedicated to email classification.

---

## 2. Database Schema

All database schemas are stored in [schema.sql](file:///c:/Users/MGR/Desktop/automation/supabase/schema.sql).

### Data Modeling Decisions
- **Unified Profiles and Auth**: Profiles tie users to their synced data. The `profiles` table anchors all Gmail emails, threads, and credentials.
- **Cascading Threads and Emails**: Threads are treated as first-class citizens. Emails reference a parent Thread. If a thread is deleted, its emails cascade-delete automatically.
- **Separated Embeddings**: Vectors are stored in a dedicated `email_embeddings` table referencing `emails.id`. This normalizes the email data, keeping the main `emails` table query performance fast while allowing multiple vector chunks per email if chunking is needed.
- **Indexes**:
  - Primary lookup columns (`user_id`, `thread_id`) are indexed to speed up queries.
  - Emails are indexed on `date desc` to ensure listing recent emails is highly efficient.
  - An **HNSW (Hierarchical Navigable Small World)** vector index is created on the embedding column for rapid cosine similarity searches:
    ```sql
    create index on email_embeddings using hnsw (embedding vector_cosine_ops);
    ```

### pgvector Embedding Design
- We embed a unified context card for each email: `Subject`, `From`, `Category`, `Summary`, and the cleaned `Body`.
- We use Google's **`gemini-embedding-001`** model which yields **3072-dimension** vectors. To fit our database structure, we use **Matryoshka Representation Learning (MRL)** by setting `outputDimensionality: 768` in the API call. This scales down the output dimensions to exactly 768 while retaining high semantic retrieval performance.

---

## 3. AI Design

### Email & Thread Summarization
- **Single Email**: Gemini generates a 1-sentence summary summarizing the core instruction/event.
- **Thread Context**: We retrieve all emails in a thread, order them chronologically, and submit them in a structured template to Gemini to create a 1-3 sentence summary covering the complete conversation arc, decisions, and action items.

### RAG Pipeline & retrieval
1. **Query analysis**: The user query is passed to Gemini, which acts as a query router to extract structured filters: `sender`, `category`, `startDate`, `endDate`, `searchTerm`, and `semanticQuery`.
2. **Hybrid Retrieval**:
   - If metadata filters are active (e.g. "rejected job applications this month"), the system does a fast SQL query on the `emails` table matching the category `Job / Recruitment` and date ranges.
   - It simultaneously runs a vector search using the `match_emails` custom RPC function with the `semanticQuery`.
   - Results are combined and deduplicated.
3. **Synthesis & Hallucination Prevention**:
   - The LLM is supplied with the exact retrieved context.
   - It is strictly prompted to base answers **ONLY** on the context, and output `"I couldn't find any information about that in your emails"` if the answer isn't present, preventing hallucination.
   - Attributions are enforced in the format `[Email: "Subject", From: "Sender", Date: "YYYY-MM-DD", ID: "email_id"]`.

### NVIDIA NIM Model
- We selected **`meta/llama-3.1-8b-instruct`** on NVIDIA NIM.
- **Role**: This model is optimized for single-token or low-latency extraction tasks. It handles email classification (assigning categories like Finance, Recruitment, Newsletters) fast and reliably, reserving Gemini's massive context window for RAG synthesis and thread-level summaries.

---

## 4. Gmail API Strategy

### Sync Workflow
- **Initial Sync**: Requests recent emails (up to a safe limit of 5-20 emails to fit within free-tier API quotas) paginating via `nextPageToken`.
- **Incremental Sync**: The backend stores the `last_sync_time` in the database. During subsequent sync calls, it queries Gmail using `after:${last_sync_timestamp_seconds}`, which only fetches emails received since the last sync.

### Rate Limiting & Quota Management
- To protect against Google API rate limits during large inboxes, email detail retrieval uses **`p-limit`** to constrain concurrency to a gentle sequential flow (concurrency of 1) with a **500ms spacing delay** between emails to avoid hitting Gemini free-tier limits.
- All requests are wrapped in an **exponential backoff retry mechanism** that catches `429 (Too Many Requests)` and `503 (Service Unavailable)` errors, waits, and retries with doubling delays.

---

## 5. Tool & Technology Decisions

- **Vite + React (TypeScript)**: Standard modern frontend, extremely fast hot reload, type-safe, compile-time checks.
- **Express + Node.js (TypeScript)**: Highly portable, allows sharing TypeScript interfaces, non-blocking asynchronous event loop for concurrent fetch queues.
- **Supabase**: Postgres out of the box with the `pgvector` extension, eliminating separate vector database infrastructure.
- **Gemini 3.1 Flash Lite**: Highly responsive, supports large context windows, cost-effective, and fully authorized with our API free-tier quotas.

---

## 6. Trade-offs & Limitations

1. **In-Memory Concurrency**: We use a simple `p-limit` queue. For large-scale production, this should be offloaded to a background task queue (e.g., BullMQ with Redis) to persist sync jobs.
2. **HTML Email Parsing**: Built a custom HTML tag, style-sheet, and script cleaner to extract clean text. In production, a dedicated HTML-to-text parser (like `html-to-text`) would improve text formatting.
3. **Single User Focus**: The server uses simple request parameters for user separation. In production, this would be tied to JWT auth tokens from Supabase Auth middleware.
