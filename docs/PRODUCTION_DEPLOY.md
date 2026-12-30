––# AIETNEST Production Deployment & Google Play Store Guide

This guide covers the remaining external steps required after the code-level production blockers are complete.

---

## 1. Provision PostgreSQL & Deploy the API (`backend/`)

### Option A: Render Blueprint (uses [`render.yaml`](../render.yaml))
1. Push this repository to GitHub.
2. In Render Dashboard → **New** → **Blueprint**, select your repo.
3. Render provisions `aietnest-db` (PostgreSQL) and `aietnest-api` (Docker using `backend/Dockerfile`).
4. Fill in every required secret (`sync: false`):
   - `AUTH_SECRET` — generate with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
   - `ALLOWED_ORIGINS` — comma-separated HTTPS web origins (leave blank if mobile-only)
   - `AO_ADMIN_EMAIL`, `AO_ADMIN_PASSWORD`
   - `WARDEN_ADMIN_EMAIL`, `WARDEN_ADMIN_PASSWORD`
   - `SWO_ADMIN_EMAIL`, `SWO_ADMIN_PASSWORD`
   - `HOD_ADMIN_EMAIL`, `HOD_ADMIN_PASSWORD`
   - `GUARD_ADMIN_EMAIL`, `GUARD_ADMIN_PASSWORD`
   - `STUDENT_DEFAULT_PASSWORD` (for seeded demo students; remove/rotate in production)
5. Verify health endpoint:
   ```bash
   curl https://YOUR_API_DOMAIN/api/health
   ```
   Confirm `"status":"online"` and `"engine":"postgresql"`.

### Migrating Existing Local JSON Data (Optional)
If migrating `backend/data/db.json` into PostgreSQL:
```bash
cd backend
set DATABASE_URL=postgres://...
node migrate-json-to-pg.js
```

---

## 2. Configure Production API URL in `frontend/eas.json`
Replace `https://YOUR_API_DOMAIN/api` in [`frontend/eas.json`](../frontend/eas.json) under both `preview.env.EXPO_PUBLIC_API_URL` and `production.env.EXPO_PUBLIC_API_URL` with your deployed HTTPS backend URL.

---

## 3. Build Android APK (Testing) & AAB (Play Store) with EAS
```bash
cd frontend
npm install -g eas-cli
eas login
eas build:configure

# Internal test APK (install directly on Android phones)
eas build --platform android --profile preview

# Play Store release bundle (.aab)
eas build --platform android --profile production
```

---

## 4. Google Play Console Checklist
1. **Register Developer Account** (\$25 one-time fee at play.google.com/console) and complete identity verification.
2. **Create App:** Name `AIETNEST`, Package ID `edu.aiet.aietnest`.
3. **Host Privacy Policy URL:** Customize [`docs/PRIVACY_POLICY.md`](PRIVACY_POLICY.md) with your real institution name and support email, host it over public HTTPS (e.g., GitHub Pages or college website), and paste the URL in Play Console.
4. **Data Safety Form:** Declare collection of Name, Email, Phone number, User ID (USN), Optional Photos, and note:
   - Data encrypted in transit (HTTPS)
   - Users can request/perform data deletion in-app (**Profile → Delete Account Permanently**)
5. **App Access (Reviewers):** Provide a test student USN + password and optionally a test Guard/Admin credential in Play Console's *App access* section so Google reviewers can sign in.
6. **Store Listing Assets:** 512×512 icon, 1024×500 feature graphic, and at least 2–4 phone screenshots.
7. **Upload AAB & Testing Track:**
   - Upload the `.aab` from `eas build --platform android --profile production`.
   - For **personal** developer accounts created after Nov 2023, Google requires a **Closed Testing** track with at least **12–20 testers opted in for 14 continuous days** before applying for Production access.
   - **Organization** accounts (e.g., college D-U-N-S verified account) can go straight to Internal/Production review.
8. **Submit for Review:** Typical review takes 1–7 days after submission.

---

## 5. iOS Build & App Store Checklist (Optional)
1. **Apple Developer Account:** Enroll at developer.apple.com (\$99/year).
2. **Permissions Already Configured:** [`frontend/app.json`](../frontend/app.json) includes `ios.bundleIdentifier: "edu.aiet.aietnest"`, `ios.buildNumber: "1"`, and the `expo-image-picker` plugin (`photosPermission`, `cameraPermission`, `microphonePermission: false`).
3. **Cloud Build from Windows (no Mac needed):**
   ```bash
   eas build --platform ios --profile production
   ```
4. **Submit to TestFlight / App Store Connect:**
   ```bash
   eas submit --platform ios --profile production
   ```
5. **App Review Notes:**
   - Provide the same test student credentials (and optional Guard/Admin credentials) in App Store Connect.
   - Link the same live HTTPS Privacy Policy URL.
   - In-app account deletion is already available under **Profile → Account & Security → Delete Account Permanently**.
   - Note: On iOS, `expo-screen-capture` alerts users on screenshots (`addScreenshotListener`) rather than fully blocking OS screenshot capture.

---

## 6. Pre-Launch Security Checklist
- [ ] Real HTTPS API URL set in `frontend/eas.json` (`EXPO_PUBLIC_API_URL`)
- [ ] Strong unique `AUTH_SECRET` (≥ 32 chars) and unique staff passwords set in hosting env vars
- [ ] `NODE_ENV=production` set on backend server
- [ ] Live PostgreSQL backups enabled in database provider dashboard
- [ ] Tested Guard login can scan gates but gets `403` on leaves/students/health/academics/audit routes
- [ ] Tested student registration, login, change password, sign out, and permanent account deletion
- [ ] Privacy Policy hosted on live HTTPS URL with real contact email
