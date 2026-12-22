# Attendance Tracker Frontend

Static HTML, CSS, and vanilla JavaScript modules. The frontend sends API
requests only through `js/core/api.js` and keeps no Supabase service key.

## Run locally


Use Node.js 20 or newer. From this directory:

```powershell
npm.cmd install
npm.cmd run dev
```

Run the backend in a separate terminal from `attendance-tracker-backend`:

```powershell
npm.cmd install
npm.cmd run dev
```

Open `http://localhost:5500` (the frontend dev server listens on localhost,
not the laptop's LAN IP). The backend should respond at
`http://localhost:3000`; change the API origin in `js/config.js` when using a
different backend. Configure Supabase SQL/Auth and backend environment values
using the backend README before signing in.

If port 5500 is already in use, inspect its owner in PowerShell:

```powershell
$listener = Get-NetTCPConnection -LocalPort 5500 -State Listen
Get-Process -Id $listener.OwningProcess
```

Stop a stale `http-server` from its terminal with Ctrl+C, or stop VS Code Live
Server from the Command Palette using `Live Server: Stop Live Server`. Do not
stop the `Code` process itself; that closes the editor.

The seeded local admin login is `admin@attendance.test` with password
`Attendance123!` after running the development seed. The seed also creates
teacher and student accounts; see the backend API guide for their addresses.

## Phase 1 screens

- Login, password recovery, and reset use the backend Supabase Auth routes.
- Profile loads current details from `/auth/me` and saves through `/users/:id`;
  password changes use `/auth/change-password`.
- Admin Users supports search, role/status filters, pagination, create/edit,
  account disable, and CSV import.

## Deployment

Deploy the static files on Netlify, Vercel, or GitHub Pages. Set
`API_BASE_URL` in `js/config.js` to the deployed backend's `/api` URL, add the
site's exact origin to backend `FRONTEND_URL`, and add the reset page URL to
Supabase Auth's allowed redirect URLs. Camera features require HTTPS in
production.

## Face attendance (Phases D and E)

The face registration and kiosk pages load face-api.js from its CDN and load
the detector, landmark, and recognition weights from this repository's
`models/` folder. Those model weights come from the upstream
[face-api.js weights directory](https://github.com/justadudewhohacks/face-api.js/tree/master/weights);
the upstream MIT license is included in `LICENSE.face-api.md`. Keep all seven
files in `models/` when deploying the static site.

Face registration is opt-in. The browser sends numerical descriptors only;
camera frames are not uploaded or saved. The kiosk's blink/head-turn challenge
is a basic deterrent, not security-grade liveness verification. Camera use
requires HTTPS or `http://localhost`; plain HTTP over a LAN IP is blocked by
browser camera permissions. Use localhost on the laptop, or an HTTPS tunnel
when testing from a phone.

The Leave Requests page supports private PDF/JPEG/PNG attachments up to 5 MB.
The Notifications page refreshes unread counts every 30 seconds.

## Camera selection and diagnostics

Camera pages request permission before listing labels, prefer the remembered
device and built-in cameras, and mark virtual cameras. Use the picker to hide
virtual devices, change cameras, and remember a choice on this device. Face
check-in/registration and the kiosk use the shared camera stream helper; QR
scanners pass the selected device ID to html5-qrcode. Camera access requires
HTTPS or `localhost`. The administrator and teacher sidebar includes Camera
test for camera IDs, automatic-choice diagnostics, and a live preview.

## Reports and school administration (Phases F–H)

Administrators and teachers can filter student attendance summaries and
monthly class sheets, view personal attendance history, and export CSV, Excel,
or PDF files. Excel and PDF export libraries load from their documented CDNs.
Administrators can search the audit log, update attendance settings, upload a
private school logo, and manage holidays individually or by CSV.

Apply the backend's new `sql/08_settings_holidays.sql` migration after
migrations 05–07. The existing settings and holidays tables and their RLS
policies are already defined by migrations 01–02. Configure an email delivery
provider separately before enabling actual outbound email; the current toggle
stores the school preference while in-app notifications continue to work.

The service worker uses network-first caching only for same-origin static
files. It never caches `/api/` requests or requests with an Authorization
header, so authenticated responses are not stored offline.

## Final manual verification

1. As admin, view the report summary and monthly grid, compare counts against
   attendance records, then download CSV, Excel, and PDF exports.
2. Filter the audit log by actor, action, entity, and date; expand an event to
   inspect its old/new values.
3. Update the school name, upload a logo, change the late default, minimum
   rate, face threshold, geofence, and alert limits; start a new session and
   confirm the applicable settings take effect.
4. Add, edit, delete, and CSV-import holidays; confirm monthly report flags
   and that closing a session on a holiday does not create absences.
5. As teacher, verify reports and audit/settings access restrictions.
6. As student, verify that student dashboard/check-in/history remain limited
   to the signed-in student's records.
7. As kiosk operator, test a face-enabled session, unknown face, duplicate
   check-in, location enforcement, and exit PIN.
8. Confirm API requests are not served from the service-worker cache; use
   `localhost` or HTTPS for camera access.
