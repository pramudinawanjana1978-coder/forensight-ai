# ForenSight AI

ForenSight AI is an undergraduate digital forensics application for case and evidence management, SHA-256 integrity checks, custody tracking, local log analysis, and PDF reporting. The React/Vite frontend uses Tailwind, Lucide, and Recharts. The Express API uses MongoDB, Mongoose, and a private evidence directory.

## Railway demo

Use synthetic data only. Both services consume trial credit. Monitor usage and stop the demo when finished.

1. In the existing Railway project and environment choose **New → Database → MongoDB**. Name the service `MongoDB`, keep its database volume, and wait for it to start. Use the private connection. Remove any public TCP proxy if unused. Do not import local data.
2. In **forensight-ai → Settings**, select GitHub branch `main`, repository root `/` and the root `Dockerfile`. Clear custom build and start commands and any stale Dockerfile path override. Keep one replica. Under Networking generate a public domain with automatic port detection. Set the deployment health check path to `/healthz` (200 when MongoDB is connected).
3. In **forensight-ai → Variables** add `MONGO_URI=${{MongoDB.MONGO_URL}}`. Use Railway's reference picker and verify the referenced URL uses the private host. Railway supplies `PORT` and `RAILWAY_PUBLIC_DOMAIN`. The app derives the allowed HTTPS origin automatically. Leave `FRONTEND_ORIGIN` unset or set it to `https://${{RAILWAY_PUBLIC_DOMAIN}}` without a trailing slash. Clear local overrides including `VITE_API_ORIGIN` and `FORENSIGHT_BIND_HOST`. The image sets `NODE_ENV=production`, `SERVE_FRONTEND=true` and `EVIDENCE_DIRECTORY=/var/lib/forensight/evidence`. No session secret variable is needed.
4. For the first deployment only, add private app variables `FORENSIGHT_BOOTSTRAP_EMAIL` and `FORENSIGHT_BOOTSTRAP_PASSWORD` using a valid email and unique random password (12–128 characters). Save the credentials in a password manager. Set **Settings → Deploy → Pre-deploy Command** to `node bootstrap-admin.js`. Apply changes and deploy the updated commit. The command uses the private database and refuses to create a second administrator.
5. As soon as the log says **Initial administrator created**, clear the pre-deploy command and remove both bootstrap variables together, then apply and redeploy. Do this even if a later startup step failed. Never put credentials in commands, Git, or frontend variables.
6. Check `/healthz` for `{"ready":true}` and sign in at the same HTTPS domain. Upload a synthetic TXT log, verify it, run analysis, review custody and download a PDF. Production API writes require the exact matching Origin header.

**Uploads are temporary.** Restarts and redeployments may erase originals. MongoDB records, hashes and saved reports can remain, but verification and new analysis need the original bytes. Use a fresh demo case if a lost file is flagged as a duplicate. The persistent storage guidance below applies when retention is required.

If Dockerfile validation fails, check the deployed commit and root directory, then inspect Build logs for the first validator error and instruction or line number. Redact credentials before sharing logs.

### Troubleshooting administrator creation

Read the bracketed failure stage in the pre-deploy log. Never share the resolved URI or passwords.

- **Connection** — check the private MongoDB reference in the same environment, database readiness, credentials and authentication database. Bootstrap and server use the same URI. Without a database path the driver uses `test` for data and defaults authentication to `admin`. Keep the existing URI unchanged if it selects the intended database. Adding a path can change both data selection and authentication unless `authSource` is explicit.
- **User index initialization / administrator lookup / creation** — check database permissions, existing duplicate emails and index conflicts. Use a unique valid email (maximum 254 characters) and a 12–128 character password. Existing accounts are never promoted or replaced.
- **Lock acquisition / release** — check for overlapping deployments or an interrupted run. Wait for an active owner to finish. The lock has no automatic expiry. If it persists, inspect the database and deployment history before recovery. Do not delete or bypass the lock.
- **Administrator already exists** — verify the intended database and account. Remove the one-time command and bootstrap variables once creation is confirmed. A cleanup failure can occur after the account was saved.

## Run locally with synthetic data

1. Install Node.js 24 and MongoDB. Start a **separate** loopback MongoDB process on an unused port with an empty data directory. Do not reuse the existing MongoDB service.
2. Install dependencies with `npm ci` and `npm ci --prefix backend`.
3. Create a local backend configuration based on [the example](backend/.env.example). Set `MONGO_URI` to the isolated database and `EVIDENCE_DIRECTORY` to a dedicated empty directory. Set `FRONTEND_ORIGIN=http://localhost:5173`; use the same hostname in the browser. Keep this configuration out of Git. Start the backend from the `backend` directory with `npm start`, or supply all backend configuration variables in the shell.
4. In a separate shell, supply the **same isolated** `MONGO_URI` and set `FORENSIGHT_BOOTSTRAP_EMAIL` and `FORENSIGHT_BOOTSTRAP_PASSWORD` through your local secret-management procedure. Then run `npm --prefix backend run bootstrap-admin`. The bootstrap requires an explicit database URI and a password of 12–128 characters. Clear the bootstrap secret variables afterward. The public API does not offer administrator registration.
5. From the workspace root run `npm run dev` and open `http://localhost:5173`. Sign in as the administrator. Use **User Management** to create Investigator and Viewer accounts and assign existing cases. Administrators can list legacy cases before any memberships are added.

The development frontend defaults to `http://localhost:5000`. Override it at build time with `VITE_API_ORIGIN` if needed. The production image serves both UI and API from the same origin.

## Workflows and permissions

- **Administrator** can access all cases, administer accounts, assign case membership, and reconcile incomplete upload audits.
- **Investigator** can create cases and manage cases assigned to them, including uploading, verifying, analyzing, and generating reports.
- **Viewer** can read assigned cases, evidence metadata, custody, verification history, analysis and PDFs. Viewer writes are rejected by the API. Login and logout remain available.
- Archiving retains case IDs, evidence, and history. Archived cases are available through `GET /api/cases?archived=true`, and authorized historical APIs still work.
- Upload supports LOG, TXT, CSV, and JSON with a 10 MiB limit. The rule engine processes valid UTF-8 LOG and TXT after comparing the SHA-256 hash of the exact bytes being decoded. Rule alerts and an optional model score appear independently under **Log Analysis**.
- Reports capture one evidence item and, optionally, a saved run. Downloads require case access. The PDF includes up to 100 latest verification and custody entries and 100 suspicious line references. The report records the latest **recorded** verification and does not initiate a new check.

## Data and API

| Model | Purpose |
| --- | --- |
| Case and Counter | Case number, metadata, workflow status, membership, archival |
| Evidence | Case reference, original SHA-256, file metadata, private path and upload audit state |
| Verification | Comparison results, timestamp, original and current SHA-256 |
| ChainOfCustody | Evidence and case reference, event type, actor ID, UTC date, details and hash |
| User and Session | Role, salted scrypt hash, opaque session token digest and expiration |
| AnalysisRun | Verification, actor and evidence references, hashes, rule version, statistics, findings and model metadata |
| Report | Case and author references, PDF bytes and SHA-256 |

A session cookie authenticates requests. Existing custody events retain their recorded actor text. Recent custody and analysis-based dashboard metrics are scoped to accessible active cases. Event and risk counts use the latest successful analysis per evidence item.

| Method and path | Operation |
| --- | --- |
| POST /api/auth/login, POST /api/auth/logout, GET /api/auth/me | Session lifecycle |
| GET /api/users, POST /api/users | Administrator account management |
| GET /api/cases, POST /api/cases, PATCH /api/cases/:id, DELETE /api/cases/:id | List, create, update, or archive cases |
| PATCH /api/cases/:id/members | Administrator replaces the membership list with user IDs |
| GET /api/evidence?caseId=:id, POST /api/evidence | List or upload evidence. Upload uses multipart `caseId` and `file` |
| POST /api/evidence/:id/verify, GET /api/evidence/:id/history | Run an integrity check or retrieve historical comparisons |
| GET /api/evidence/:id/custody, POST /api/evidence/:id/custody/handoff | View custody or record an authorized handoff with `recipientId` and `reason` |
| POST /api/evidence/:id/reconcile-upload | Administrator replays pending upload custody writes |
| POST /api/evidence/:id/analyze | Verify evidence and store a result. Set `Idempotency-Key` to replay the same successful result |
| GET /api/evidence/:id/analyses?page=1, GET /api/evidence/:id/analyses/:runId | Retrieve analysis history (20 per page) or a result |
| GET /api/cases/:id/reports, POST /api/cases/:id/reports | List recent report metadata or generate a PDF with `evidenceId` and optional `runId` |
| GET /api/cases/:id/reports/:reportId | Authorized PDF download |
| GET /api/dashboard/stats, GET /healthz | Authorized aggregate stats and public readiness |

## Anomaly model

`npm --prefix backend run evaluate-model` compares the original Isolation Forest and the current local robust tail detector on the same seeded synthetic log holdouts. The new model learns per-feature medians and interquartile ranges from 600 normal logs per variant. It scores the largest upward deviation from the learned baseline, with a minimum scale per feature. In addition to whole-file rates it counts the densest 20-event failed-login and denial windows. When timestamps are valid on at least 80% of lines, it measures event rate, the busiest 10 seconds, and failed logins per minute. Fewer than 20 events return insufficient data. The decision threshold maximizes validation F1 subject to a 5% validation false-positive ceiling. Contributions show the score change when a feature is replaced with its training median.

| Variant | Precision | Recall | F1 | False-positive rate |
| --- | ---: | ---: | ---: | ---: |
| Untimed, original | 29.2% | 44.8% | 35.3% | 28.5% |
| Untimed, current | 84.1% | 50.5% | 63.1% | 2.5% |
| Timestamped, original | 28.1% | 27.1% | 27.6% | 24.3% |
| Timestamped, current | 88.1% | 42.1% | 57.0% | 2.0% |

The original historical results can be reproduced with `node backend/utils/anomalyBaseline.js`. Those earlier figures used independently sampled feature vectors, so use the table above for a like-for-like comparison on complete logs. The new holdouts use overlapping rates and burst intensities, with 400 normal logs and 105 untimed or 140 timestamped synthetic anomalous logs. The model still misses many synthetic anomalies. The training distributions are assumptions and these figures do not establish real-world forensic performance. The evaluation command prints the confusion matrices.

## Testing

Run `npm run lint` and `npm run build`. Launch a dedicated loopback MongoDB process on a nondefault port and set `FORENSIGHT_TEST_MONGO_PORT` to its port. Run `npm --prefix backend test`. The integration suite uses a randomly named database and an independently created temporary evidence directory. It writes, changes, and removes only files generated by that test. Stop the test instance when finished. The CI workflow provisions a separate MongoDB service.

The frontend build verifies module integration. The Chrome smoke test covers role sessions, case and evidence workflows, history, analysis, live charts, and PDF download. Interactive accessibility and the browser archival retest remain unverified.

## Security, recovery, and deployment

- CORS accepts the configured plain origin. Sessions are eight hours, HTTP-only, SameSite Strict, and Secure in production. Run production behind HTTPS on a single origin. The login rate limit is process-local. Configure independent ingress limits for request volume and concurrent uploads. Keep the backend and database off the public network.
- Store originals in a private persistent volume writable only by the service. Stored paths must resolve inside the configured evidence directory. The MongoDB unique index prevents concurrent duplicate uploads between new managed records; legacy records are checked before insertion. Keep index creation enabled and verify required indexes at startup in staging. Resolve legacy records explicitly before moving the volume. Originals and hashes are never rewritten by the application.
- A custody failure during upload leaves the evidence and a pending marker. The administrator reconciliation endpoint can replay the two upload audit events. Ambiguous filesystem or database failures can leave an unreferenced file. Compare database references with volume entries in an authorized recovery session; preserve orphan candidates and their audit context. Analysis, report, and verification audit events are separate writes. A unique key prevents duplicate saved analyses, but concurrent retries can still create multiple integrity checks. Custody is an application audit log, not a tamper-evident ledger.
- The container recipe serves the built frontend and API and expects a private MongoDB connection injected as `MONGO_URI`. Set `FRONTEND_ORIGIN` to the HTTPS origin and mount a persistent, service-owned volume at `/var/lib/forensight/evidence`. Never publish the database or the evidence volume. Validate image build, readiness, reverse-proxy TLS, browser flows, and a restore drill in staging before rollout. The image was not built or deployed from this workspace.
- Before any live change, obtain separate approval for a coordinated MongoDB backup and evidence snapshot. Capture copies at the same consistency point or schedule a pause in writes. Keep encrypted backups in a separate restricted location and keep connection secrets separate. Restore to a new isolated database and volume. Review document counts, file references, hash checks and custody timelines before any cutover. Do not restore over the original system during verification.

## Windows PowerShell quick start

Run each block in its own PowerShell terminal. Use an unused port, a **new** empty temporary directory, and synthetic files only. The examples assume the repository is in your user profile. Adjust the path if you cloned elsewhere. Add the MongoDB bin directory to PATH or replace the Get-Command expression with the full path to your installed mongod.exe.

**Terminal 1 — isolated MongoDB**

```powershell
Set-Location (Join-Path $env:USERPROFILE 'forensight-ai')
$mongoExe = (Get-Command mongod.exe -ErrorAction Stop).Source
if (Get-NetTCPConnection -LocalPort 37100 -State Listen -ErrorAction SilentlyContinue) { throw 'Port 37100 is in use' }
$mongoData = Join-Path $env:TEMP ('forensight-local-db-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $mongoData | Out-Null
Write-Output "Isolated MongoDB directory: $mongoData"
& $mongoExe --bind_ip 127.0.0.1 --port 37100 --dbpath $mongoData
```

**Terminal 2 — dependencies, administrator, and API**

```powershell
Set-Location (Join-Path $env:USERPROFILE 'forensight-ai')
npm.cmd ci
if ($LASTEXITCODE) { throw 'Frontend dependency installation failed' }
npm.cmd ci --prefix backend
if ($LASTEXITCODE) { throw 'Backend dependency installation failed' }
$env:MONGO_URI = 'mongodb://127.0.0.1:37100/forensight_dev'
$env:EVIDENCE_DIRECTORY = Join-Path $env:TEMP ('forensight-local-evidence-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:EVIDENCE_DIRECTORY | Out-Null
Write-Output "Isolated evidence directory: $env:EVIDENCE_DIRECTORY"
$env:PORT = '5000'
$env:FORENSIGHT_LOAD_DOTENV = 'false'
$env:FORENSIGHT_BIND_HOST = '127.0.0.1'
$env:FRONTEND_ORIGIN = 'http://localhost:5173'
$env:SERVE_FRONTEND = 'false'
$env:NODE_ENV = 'development'
$adminEmail = Read-Host 'Administrator email'
$adminSecret = Read-Host 'Administrator password (12 to 128 characters)' -AsSecureString
$admin = [pscredential]::new($adminEmail, $adminSecret)
$env:FORENSIGHT_BOOTSTRAP_EMAIL = $admin.UserName
$env:FORENSIGHT_BOOTSTRAP_PASSWORD = $admin.GetNetworkCredential().Password
try {
    npm.cmd --prefix backend run bootstrap-admin
    if ($LASTEXITCODE) { throw 'Administrator bootstrap failed' }
} finally {
    Remove-Item Env:FORENSIGHT_BOOTSTRAP_EMAIL,Env:FORENSIGHT_BOOTSTRAP_PASSWORD
}
node backend/server.js
```

Keep the printed MongoDB temporary data location and the value of `EVIDENCE_DIRECTORY` together if you want to restart this synthetic environment. Bootstrap is a one-time operation per database. For a restart, set the same explicit database URI and evidence directory and run `node backend/server.js` again.

**Terminal 3 — frontend**

```powershell
Set-Location (Join-Path $env:USERPROFILE 'forensight-ai')
$env:VITE_API_ORIGIN = 'http://localhost:5000'
npm.cmd run dev -- --host localhost --port 5173 --strictPort
```

Open `http://localhost:5173`, sign in, and assign test users to cases in **User Management**. Stop the three foreground processes with Ctrl+C when finished.

**Validation commands**

```powershell
Set-Location (Join-Path $env:USERPROFILE 'forensight-ai')
$env:FORENSIGHT_TEST_MONGO_PORT = '37100' # Dedicated isolated instance from Terminal 1
npm.cmd --prefix backend test
npm.cmd --prefix backend run evaluate-model
npm.cmd run lint
npm.cmd run build
$env:FORENSIGHT_MONGOD = (Get-Command mongod.exe -ErrorAction Stop).Source
node backend/test/restore-drill.js
```

The restore drill starts two separate temporary MongoDB instances itself. Continue browser verification with the [manual browser checklist](#manual-browser-checklist). The archival retest is pending manual verification.

## Manual browser checklist

Start the three terminals in the quick start above. In a fourth PowerShell terminal, check readiness and generate a disposable log:

```powershell
Set-Location (Join-Path $env:USERPROFILE 'forensight-ai')
Invoke-RestMethod 'http://localhost:5000/healthz'
$fixtureRoot = Join-Path $env:TEMP ('forensight-manual-fixtures-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $fixtureRoot | Out-Null
$fixture = Join-Path $fixtureRoot 'synthetic-manual.log'
$start = [datetimeoffset]'2024-01-01T00:00:00Z'
$lines = 0..99 | ForEach-Object {
    $timestamp = $start.AddSeconds(6 * $_).ToString('yyyy-MM-ddTHH:mm:ssZ')
    $message = if ($_ -ge 30 -and $_ -lt 60) { 'login failed' } else { 'request completed' }
    "$timestamp $message"
}
[IO.File]::WriteAllLines($fixture, [string[]]$lines, [Text.UTF8Encoding]::new($false))
$fixtureHash = (Get-FileHash -LiteralPath $fixture -Algorithm SHA256).Hash
Write-Output "Upload: $fixture"
Write-Output "Expected SHA-256: $fixtureHash"
```

1. Open `http://localhost:5173`. Try one intentionally wrong password and confirm an error. Sign in with the locally bootstrapped administrator. Confirm **Investigation Overview** loads and **User Management** is available.
2. Create two cases named **Synthetic walkthrough** and **Synthetic restricted**. In **User Management**, create a synthetic Investigator and Viewer such as `investigator@example.test` and `viewer@example.test`. Assign both to **Synthetic walkthrough** only.
3. Sign in as the Investigator. Confirm **Synthetic restricted** is absent. Open **Evidence Manager**, select **Synthetic walkthrough**, and upload the generated log. The displayed original hash should match `$fixtureHash`, ignoring case. Upload the same file again and confirm the duplicate is rejected.
4. Click **Verify Integrity**. Confirm the digests match. Open **Verification History** and **Chain of Custody History**. Confirm the verified record and upload and verification events are listed. Optionally record a synthetic custody handoff to the assigned Viewer.
5. Click **Analyze evidence**, then run the analysis. Confirm 100 events and 30 failed logins, saved history, rule findings with source line numbers, and a separate scored model result. Open another section and return to the saved analysis to verify persistence.
6. Under **Reports**, select the case, evidence and saved analysis. Generate and download the PDF. Open it and check the case, evidence hash, findings and custody. Compare the downloaded file's SHA-256 with the report card:

   ```powershell
   $pdf = Read-Host 'Full path to the downloaded synthetic PDF'
   Get-FileHash -LiteralPath $pdf -Algorithm SHA256
   ```

7. Return to **Dashboard** and confirm the authenticated case, evidence, analysis and report totals and charts reflect the work. In DevTools, try a 390 px viewport and confirm the chart grid fits. Use network throttling and reopen Dashboard to observe its loading state, then restore the default network setting.
8. Sign in as the Viewer. Confirm case status controls are disabled and case creation, upload, verification, analysis execution and report generation are unavailable. Existing history, saved analyses and downloads should remain readable for the assigned case.
9. To check a mismatch in the UI, modify **only** the stored copy of the synthetic log with the guarded commands below. Sign back in as Investigator and verify the file again. Confirm integrity fails and **Analyze evidence** rejects the altered bytes. The recorded original hash should still match the fixture.
10. Sign in as Administrator. In **Investigation Cases**, click **Archive case** on **Synthetic walkthrough** and confirm the prompt. Check that the case disappears from the active list. Confirm the case remains in the archived API response by opening `http://localhost:5000/api/cases?archived=true` in the same signed-in browser. This is the outstanding manual verification step.

For step 9, run this in the fourth terminal where `$fixtureHash` is available. Paste only the new evidence directory printed by Terminal 2. The command requires exactly one uploaded LOG file and verifies its hash before changing the synthetic copy.

```powershell
$pastedPath = Read-Host 'Exact temporary evidence directory printed by Terminal 2'
$isolatedRoot = (Get-Item -LiteralPath $pastedPath -ErrorAction Stop).FullName
$tempRoot = (Get-Item -LiteralPath $env:TEMP).FullName
$expectedPrefix = Join-Path $tempRoot 'forensight-local-evidence-'
if (-not $isolatedRoot.StartsWith($expectedPrefix, [StringComparison]::OrdinalIgnoreCase) -or
    ((Get-Item -LiteralPath $isolatedRoot).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'This is not a fresh walkthrough evidence directory'
}
$storedLogs = @(Get-ChildItem -LiteralPath $isolatedRoot -File -Filter '*.log')
if ($storedLogs.Count -ne 1 -or ($storedLogs[0].Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    (Get-FileHash -LiteralPath $storedLogs[0].FullName -Algorithm SHA256).Hash -ne $fixtureHash) {
    throw 'Expected exactly one verified copy of the synthetic fixture'
}
Add-Content -LiteralPath $storedLogs[0].FullName -Value 'synthetic mismatch test' -Encoding ascii
```

Stop the local processes with Ctrl+C when finished. Keep the test database and evidence directories together if you plan to reuse the walkthrough.
