# SupplySync AI — Complete Backend & Firebase Setup Guide

This guide covers configuring the Firebase backend on the **Firebase Spark (free) plan**, Cloud Firestore (14 canonical collections), Firebase Authentication, Security Rules, Composite Indexes, idempotent demo seeding, and the Python FastAPI AI backend for the existing **SupplySync AI** Expo + React Native + TypeScript app.

> **Spark Plan Compatibility (No Billing / No Firebase Storage):**
> Firebase Cloud Storage is **not** initialized, required, or deployed. Invoice references, handover proofs, and dispute evidence store structured metadata, text descriptions, and **optional external `http://` / `https://` URLs** directly in Firestore. No binary files are uploaded or stored by SupplySync AI.

---

## 1. Architecture Summary

- **Frontend (strictly preserved):** Existing React Native + Expo (`~58.1.4`) + TypeScript app. No UI redesign or screen rewrites were performed. All screens read/write via `src/store/useAppStore.ts`, which now integrates directly with `src/services/firebase/*` when `.env` is configured.
- **Firebase Client SDK:** Firebase JavaScript SDK (`firebase`) with AsyncStorage Auth persistence (`src/services/firebase/config.ts`). We intentionally **do not** mix `@react-native-firebase/*` native packages with the JS SDK to prevent conflicting initialization systems.
- **Android `google-services.json`:** Stored at `./google-services.json` (project ID: `supplysyncai-fb81d`, Android package: `com.krishnatanna.supplysyncai`). Configured via `app.json` (`expo.android.googleServicesFile`). Because this project uses Expo Continuous Native Generation (no committed `ios/` or `android/` folders), do **not** hand-create `android/build.gradle.kts` — Expo automatically applies the Google Services plugin during `npx expo prebuild` or EAS Build.
- **AI Backend:** Separate modular Python FastAPI service at `ai_backend/` communicating securely via the Firebase Admin SDK.

---

## 2. Firebase Console Values You Must Obtain

`google-services.json` configures **Android only**. The Firebase JavaScript SDK also needs the **Web App configuration**:

1. Open [Firebase Console](https://console.firebase.google.com/) → project **`supplysyncai-fb81d`**.
2. Go to **Project Settings → General → Your apps → Add app → Web (`</>`)** (if not yet registered).
3. Copy `.env.example` to `.env` in the repository root and fill in:
   - `EXPO_PUBLIC_FIREBASE_API_KEY`
   - `EXPO_PUBLIC_FIREBASE_APP_ID`
   - `EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID` (optional)
   - `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN` (already prefilled: `supplysyncai-fb81d.firebaseapp.com`)
   - `EXPO_PUBLIC_FIREBASE_PROJECT_ID` (already prefilled: `supplysyncai-fb81d`)
   - `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` (already prefilled: `343772093899`)
4. Enable **Firebase Authentication → Sign-in method → Email/Password**.
5. Create **Cloud Firestore Database** (Standard / Native mode).
6. Do **not** enable Firebase Storage or billing — the app runs completely on the Spark (free) plan.
7. Generate a **Service Account Key** for the Python AI backend and seed script:
   - **Project Settings → Service accounts → Generate new private key**
   - Save it at `ai_backend/service-account.json` (**never commit** — already gitignored).

---

## 3. Deploy Security Rules & Composite Indexes

```powershell
npm install -g firebase-tools
firebase login
firebase use supplysyncai-fb81d
firebase deploy --only firestore:rules,firestore:indexes
```

Files deployed:
- `firestore.rules` — membership-verified, role/permission-aware rules across all 14 collections (default deny catch-all, append-only `shipmentEvents` & `auditLogs`, locked order snapshot protection, validated optional external URLs for invoices/disputes, client-write-disabled `aiRecommendations`).
- `firestore.indexes.json` — composite indexes for all real queries.

*(Note: `storage.rules` is retained only as an unused historical file and is removed from `firebase.json` so Storage is never required or deployed.)*

---

## 4. Exact 14 Firestore Collections & Relationships

| # | Collection | Document ID | Foreign-Key Equivalents | Notes |
|---|---|---|---|---|
| 1 | `users` | Auth `uid` | `activeBusinessId` → `businesses` | `activeRole`/`activeBusinessId` are **never** authorization proof |
| 2 | `businesses` | Auto ID (or seed ID) | `ownerUserId` → `users` | 9 canonical business types supported |
| 3 | `businessMemberships` | `${userId}__${businessId}` | `userId` → `users`, `businessId` → `businesses` | Deterministic ID prevents duplicates |
| 4 | `products` | Auto ID | `businessId` → `businesses`, `ownerId` → `users` | MOQ ≤ available qty enforced |
| 5 | `orders` | Auto ID | `buyerBusinessId`, `supplierBusinessId` → `businesses`; `productId` → `products` | Quotations + orders + immutable `confirmedSnapshot` |
| 6 | `warehouses` | Auto ID | `businessId` → `businesses` | Multi-warehouse support |
| 7 | `inventory` | `${businessId}__${warehouseId}__${productId}` | `businessId`, `warehouseId`, `productId` | Transactional stock updates; prevents overselling |
| 8 | `shipments` | Auto ID | `orderId` → `orders`; `transporterId` → `transporters`; business IDs | Tracks multi-stage handovers |
| 9 | `shipmentEvents` | Auto ID | `shipmentId` → `shipments`; `orderId` → `orders` | **Append-only**; unique transporter stage assignment |
| 10 | `transporters` | Auto ID | `businessId` → `businesses` | Fleet & vehicle metadata |
| 11 | `notifications` | Auto ID or dedup key | `recipientUserId` → `users`, `recipientBusinessId` → `businesses` | Deduplicated on retry |
| 12 | `disputes` | Auto ID | `orderId`, `shipmentId`, business IDs | Preserves original dispatch/invoice quantities |
| 13 | `auditLogs` | Auto ID | `actorUserId`, `actorBusinessId` | **Append-only**; no client update/delete |
| 14 | `aiRecommendations` | Auto ID | `businessId` → `businesses`, `relatedRecordIds` | Written by Python AI backend (Admin SDK) or demo seed |

---

## 5. Seed Demo Data & Provision Demo Auth Accounts

### Step A — Dry-run validate (no Firebase connection needed)

```powershell
node scripts/seedFirestore.mjs --dry-run
```

### Step B — Provision real Firebase Auth accounts & seed all 14 collections

```powershell
npm install --no-save firebase-admin
$env:GOOGLE_APPLICATION_CREDENTIALS=".\ai_backend\service-account.json"
$env:DEMO_SEED_PASSWORD="ChooseAStrongTempPassword!"
node scripts/seedFirestore.mjs --provision-auth
```

Demo accounts created (no passwords hardcoded in source):
- `aarav@kaveritextiles.in` — multi-role (`buyer`, `manufacturer`, `supplier`, `warehouse_operator`)
- `priya@saurashtracotton.in` — `supplier`, `wholesaler`
- `desk@konguspinners.in` — `manufacturer`, `supplier`
- `vikram@deshlogistics.in` — `transporter`
- `meera@southhubwarehouse.in` — `warehouse_operator`, `retailer`
- `connect@malwaagri.in` — `wholesaler`, `supplier`
- `buying@bazaarfresh.in` — `retailer`, `buyer`

### Step C — Cleanup demo records only

```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS=".\ai_backend\service-account.json"
node scripts/seedFirestore.mjs --cleanup
```

Only documents matching `isDemoSeed == true && seedBatchId == 'demo-v1'` are deleted; real user records are untouched.

---

## 6. Run the Python FastAPI AI Backend

```powershell
cd ai_backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

See `ai_backend/README.md` for endpoints, library mapping by agent, and unit tests.

---

## 7. Operations Requiring Trusted Backend Execution

For maximum production integrity:
- **Creating `aiRecommendations`:** Performed exclusively by `ai_backend` (Firebase Admin SDK) or seed script (`allow create: if false` in `firestore.rules`).
- **Cross-business product stock reservation during Buyer-side order confirmation:** Currently supported via Firestore transaction in `orderService.ts`. If your security posture restricts `products` updates strictly to the supplier's own members, route dual-confirmation reservation through a FastAPI / Cloud Function Admin SDK endpoint (documented in `firestore.rules`).
- **Multi-user notification fan-out & automated audit enforcement:** Client services perform fan-out and append-only logging directly for immediate interactivity, while `ai_backend` handles server-originated alerts via Admin SDK.

---

## 8. Running the Existing App

```powershell
npx expo start
```

- **Before `.env` is configured:** The app runs cleanly in `demo_fallback` mode so UI testing continues uninterrupted.
- **After `.env` is configured:** Restart Metro (`npx expo start -c`). `isFirebaseConfigured` automatically becomes `true`, connecting Auth, all 14 Firestore collections, and real-time `onSnapshot` listeners without altering any UI screens or requiring Firebase Storage.
