# Gmail Intelligence Platform

An AI-powered web application that connects securely to a user's Gmail account, processes their emails intelligently, classifies them into custom categories, generates single-email and thread-level summaries, enables contextual drafted replies, and provides an AI Chat Agent using the inbox as its exclusive knowledge base (RAG).

---

## 🚀 Quick Start & Local Run Instructions

### Prerequisites
- **Node.js** (v18 or higher recommended, tested on v24)
- **NPM** (v9 or higher)
- **Supabase Account** (PostgreSQL + pgvector enabled)
- **Google Cloud Console Account** (Gmail API enabled + OAuth Credentials)
- **Google Gemini API Key** (from Google AI Studio)
- **NVIDIA NIM API Key** (from NVIDIA build)

---

### Step 1: Database Setup (Supabase)
1. Log in to your [Supabase Console](https://supabase.com/).
2. Create a new project.
3. Open the **SQL Editor** in the Supabase Dashboard.
4. Copy the SQL definitions from [supabase/schema.sql](file:///c:/Users/MGR/Desktop/automation/supabase/schema.sql) and execute them. This will create all required tables, HNSW vector indexes, and the `match_emails` custom RPC function.

---

### Step 2: Google Gmail API & OAuth Setup
1. Go to the [Google Cloud Console](https://console.cloud.google.com/).
2. Create a new Project and search for the **Gmail API**, then click **Enable**.
3. Go to **OAuth Consent Screen**:
   - Choose **External** user type.
   - Fill in app details and add the following scopes:
     - `https://www.googleapis.com/auth/gmail.readonly`
     - `https://www.googleapis.com/auth/gmail.send`
     - `https://www.googleapis.com/auth/gmail.modify`
     - `https://www.googleapis.com/auth/userinfo.email`
   - Add your test email addresses under **Test Users** (crucial since the app is in Testing mode).
4. Go to **Credentials** -> **Create Credentials** -> **OAuth Client ID**:
   - Select application type: **Web Application**.
   - Add Authorized Redirect URIs: `http://localhost:5000/api/auth/callback`.
   - Save and download the credentials to get your `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

---

### Step 3: Configure Environment Variables
1. Duplicate the `.env.example` in the project root and name it `.env`:
   ```bash
   cp .env.example .env
   ```
2. Open `.env` and fill in your keys:
   - `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` (or anon key).
   - `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET`.
   - `GEMINI_API_KEY` (from Google AI Studio).
   - `NVIDIA_NIM_API_KEY` (from NVIDIA build).

---

### Step 4: Run the Backend
1. Open a terminal in the `backend/` folder.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the development server:
   ```bash
   npm run dev
   ```
   The backend will start on [http://localhost:5000](http://localhost:5000).

*To verify your AI API keys are configured correctly before running the full app, you can run the test script:*
```bash
npm run test-ai
```

---

### Step 5: Run the Frontend
1. Open a new terminal in the `frontend/` folder.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Set your local environment variables. Create a `.env` file inside `frontend/` and add:
   ```env
   VITE_SUPABASE_URL=your-supabase-url
   VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
   VITE_API_BASE=http://localhost:5000/api
   ```
4. Start the frontend:
   ```bash
   npm run dev
   ```
   Open [http://localhost:5173](http://localhost:5173) in your browser.

---

## 📁 Folder & Module Structure

```
├── backend/
│   ├── src/
│   │   ├── routes/
│   │   │   ├── auth.ts      # Google OAuth login and callback redirection
│   │   │   ├── sync.ts      # Triggers incremental and batch inbox syncing
│   │   │   ├── threads.ts   # Retrieves thread metadata, drafts replies
│   │   │   ├── chat.ts      # Conversational RAG queries
│   │   │   └── emails.ts    # Drafting and sending new emails, news deduplication
│   │   ├── services/
│   │   │   ├── db.ts        # Supabase client connector
│   │   │   ├── gmail.ts     # Batch fetches, rate limits, MIME compilers, sends emails
│   │   │   ├── ai.ts        # Gemini and NVIDIA NIM API actions
│   │   │   └── chat.ts      # Query parser and hybrid RAG search agent
│   │   ├── scripts/
│   │   │   └── test-ai.ts   # AI connectivity verification test script
│   │   └── server.ts        # Express server config
│   ├── tsconfig.json
│   └── package.json
│
├── frontend/
│   ├── src/
│   │   ├── App.tsx          # Main React Application UI
│   │   ├── App.css          # Layout and element styling
│   │   ├── index.css        # Global CSS variables, scrollbars, card templates
│   │   ├── supabase.ts      # Supabase client instantiation
│   │   └── main.tsx         # App bootstrap
│   ├── package.json
│   └── vite.config.ts
│
├── supabase/
│   └── schema.sql           # Database table designs and indexes
│
├── Architecture.md          # Technical design and architecture documentation
└── README.md                # General documentation and setup instructions
```
