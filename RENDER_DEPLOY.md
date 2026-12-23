# Deploying SupplySync AI Backend to Render (with Groq `openai/gpt-oss-120b`)

This guide deploys the **Python FastAPI + LangGraph + Google OR-Tools + Groq** multi-agent Control Tower (`ai_backend/`) live on **Render.com** (Free Tier) and connects your Android app (`SupplySyncAI.apk`) to it.

---

## Step 1 — Get a Free Groq API Key

1. Open [https://console.groq.com/keys](https://console.groq.com/keys) and sign in.
2. Click **Create API Key** and copy the key (`gsk_...`).
3. *(Optional for local dev)* Paste it into `ai_backend/.env` as `GROQ_API_KEY=gsk_...` (never commit `.env`!).

---

## Step 2 — Copy Your Firebase Service Account JSON (Single-Line)

Render uses the `FIREBASE_SERVICE_ACCOUNT_JSON` environment variable instead of a local file. Run this PowerShell command from the repository root to copy the minified JSON straight to your clipboard **without printing any secrets**:

```powershell
Get-Content .\ai_backend\service-account.json -Raw | ConvertFrom-Json | ConvertTo-Json -Compress | Set-Clipboard
```

---

## Step 3 — Push Code to GitHub (Secrets Are Automatically Ignored)

`.gitignore` already excludes `.env`, `ai_backend/.env`, `ai_backend/service-account.json`, `credentials.json`, `credentials/`, `*.keystore`, and `*.apk`.

```powershell
git config --global --add safe.directory F:/Btech/Projects/SupplySyncAI
git status
git add .
git commit -m "Configure Groq LLM primary engine and Render Blueprint deployment"
git push origin main
```

---

## Step 4 — Deploy on Render.com via Blueprint (`render.yaml`)

1. Sign in at [https://dashboard.render.com](https://dashboard.render.com).
2. Click **New +** → **Blueprint**.
3. Select your GitHub repository (`krishna-tanna/SupplySync`).
4. Render automatically detects [`render.yaml`](./render.yaml) and configures `supplysync-ai-backend` (`rootDir: ai_backend`, Docker, single-worker Uvicorn for 512 MB Free Tier RAM safety, health check `/health`).
5. When prompted for the two secret variables (`sync: false`), paste:
   - **`GROQ_API_KEY`**: your `gsk_...` key from Step 1
   - **`FIREBASE_SERVICE_ACCOUNT_JSON`**: paste from your clipboard (Step 2)
6. Click **Apply** and wait ~3–5 minutes for the Docker image to build and go live.
7. Verify your live backend by opening:
   - `https://<your-service>.onrender.com/health`
   - Confirm `"status": "ok"`, `"firebaseAdminReady": true`, `"langgraphReady": true`, `"ortoolsReady": true`, and `"llmEngine": "groq-gpt-oss-120b"`.

---

## Step 5 — Connect Your Android App to Render (Zero Rebuild Needed!)

1. Open **SupplySync AI** on your Android phone → **AI Control Tower**.
2. Tap the **Endpoint / Cloud icon** (or tap the status banner at the top).
3. Paste your Render URL (e.g., `https://supplysync-ai-backend-1k4y.onrender.com`) and tap **Save & Connect (Wake Render)**.
   - *Note:* Render's free tier spins down after 15 minutes of inactivity and takes ~30–45 seconds to wake up on the very first request. The app handles cold-start wake-up automatically!
4. *(Optional for future APK builds)* Set `EXPO_PUBLIC_AI_API_URL=https://<your-service>.onrender.com` in `.env` so new builds default directly to your live Render URL.
