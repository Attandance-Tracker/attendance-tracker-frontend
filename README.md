# Attendance Tracker Frontend

Static HTML, CSS, and vanilla JavaScript modules. All application API requests
use the shared client in `js/core/api.js`; set the API origin once in
`js/config.js`.

## Run locally

Use Node.js 20 or newer and PostgreSQL.

In one terminal, configure and start the backend:

```powershell
cd backend
npm.cmd install
```

Create `backend/.env` from `.env.example` and set the database values plus a
random `JWT_SECRET` of at least 32 characters. Keep `.env` private. Keep both
local frontend origins in `CORS_ORIGINS` if you may open the site as either
`localhost:5500` or `127.0.0.1:5500`.
For LAN access, add the exact origin shown in the browser to the backend
`CORS_ORIGINS` setting (for example `http://192.168.1.25:5500`) and restart
the backend. The frontend and API use the same host name with ports `5500` and
`5000`, respectively.

```powershell
npm.cmd run db:migrate
npm.cmd run create-admin
npm.cmd run dev
```

In a second terminal:

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

Open `http://127.0.0.1:5500/login.html` or `http://localhost:5500/login.html`.
The default API URL is `http://127.0.0.1:5000/api`.

## Human face recognition and calibration

The face engine uses the pinned Human IIFE from jsDelivr and loads its model
weights and TensorFlow WASM files from `frontend/models/human/`. From the
`frontend` directory, run
`powershell -ExecutionPolicy Bypass -File .\download-human-models.ps1` once to
download the ten face model `.json`/`.bin` files and three WASM binaries. Keep
those files with the frontend when hosting it. The first Human library load
still needs jsDelivr access. Face enrollment accepts one to five samples. One
clear uploaded photo is enough to enroll; additional angles can improve
matching.

Photo display storage is separate and optional. The enrollment screen asks for
photo consent separately from face enrollment consent. When allowed, the app
stores only a resized JPEG thumbnail (at most 256 by 256 pixels and 50 KB) in
the private PostgreSQL `student_photos` table. The original upload and camera
frames are discarded. Photos are read through permission-checked authenticated
API routes; missing or unreadable photos show initials. The Face data detail
panel has separate Update photo and Remove photo actions.

As admin, open **Face data** to enroll students after consent, then use
**Face calibration** with test photos labeled to enrolled students. Test photo
pixels stay in the browser; the calibration request contains embeddings and
the server returns scores only. Settings exposes both the cosine threshold and
the best-versus-second-best margin.

Face matching needs enrollment samples captured with the same Human FaceRes
model. Existing face-api.js samples are marked `Re-enroll required`. A
threshold with zero wrong matches in a small test set is only a test result;
it does not guarantee zero errors with new lighting, cameras, or people.
Browser liveness and anti-spoof scores can be fabricated by a modified client
and do not prove that an image came from a real camera. Prefer teacher/kiosk
attendance with an authenticated account, an open session, and enrolled
students; add a code or QR check for higher-risk use. The model and WASM files
are local, but camera access still requires `localhost` or HTTPS.

## Connected pages

| Page or action | API endpoint(s) | Main result |
| --- | --- | --- |
| Login, current account, logout | `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` | Bearer token session; logout revokes it |
| Dashboard | `GET /dashboard?date=YYYY-MM-DD` | Daily attendance totals |
| Students | `GET /students`, `GET /reports/student/:id`, admin student CRUD | Searchable student records and attendance summaries |
| Users | `GET/POST /users`, `PUT/PATCH /users/:id`, `POST /users/import` | Account management and CSV import |
| Classes and groups | `GET/POST /classes`, `PATCH/DELETE /classes/:id`, roster endpoints, `/enrollments` | Class schedules, enrollment, CSV import |
| Take attendance and kiosk | `/sessions`, `/attendance/manual`, session code/QR endpoints, `/attendance/check-in/student-qr` | Session roster, marks, rotating codes and QR check-in |
| Student check-in | `GET /sessions`, `/attendance/student-qr`, code/QR check-in, `/attendance/check-in/face` | Student-linked attendance and location checks when required |
| Face data and calibration | `/face/summary`, `/face/roster`, `/face/status`, `/face/register`, `/face/calibrate`, `/attendance/check-in/face`, `/attendance/check-in/face/manual-confirm` | Consented enrollment, score calibration, live check-in, and audited staff confirmation |
| Reports and CSV download | `/reports`, `/reports/student/:id`, `/attendance`, `/reports/export` | Filtered summaries, history, and CSV |
| Leave requests | `/leave`, `/leave/:id/attachment`, `/leave/:id/:decision` | Student requests, protected attachments, staff review |
| Settings and holidays | `GET/PUT /settings`, `/settings/holidays` | School rules, geofence, logo, and holiday calendar |
| Notifications | `/notifications`, read, read-all, delete routes | Signed-in user's own notifications |
| Audit log | `GET /audit-logs` | Admin-only filtered audit events |

The complete request/response map is in [API-CONTRACT.md](API-CONTRACT.md).

Password recovery and reset routes return a clear `503` until the school
configures an email delivery provider. The API does not claim to send recovery
messages without one. The kiosk exit PIN is also disabled until
`KIOSK_EXIT_PIN_HASH` is set in the backend environment. Check-in geofences
require a configured location and radius in Settings.

## Browser checks

1. Open the login page from the same host spelling used in `CORS_ORIGINS`, sign
   in with an administrator, then sign out and sign back in as a teacher or
   student account.
2. As admin, create teacher/student accounts and classes. Open a class roster,
   enroll students, and verify the counts and CSV import results.
3. Create a session with manual, code, QR, or face enabled. Mark attendance,
   scan a student ID QR, and verify a student can check in only while enrolled.
4. Configure a geofence in Settings, create a session requiring it, and try a
   check-in both inside and outside its radius.
5. Submit a student leave request and review it as an authorized staff member.
   Open the attachment through the page so the bearer token is sent.
6. Open Reports, filter dates, open a student summary, and download the CSV.
   Check notifications and the admin audit log after creating or reviewing
   records.
7. Use logout and verify the protected page returns to login after a revoked
   or expired token.

Camera features require a secure browser context (`localhost` or HTTPS) and
camera permission. On the computer running the frontend, open
`http://localhost:5500` (or `http://127.0.0.1:5500`) to use its camera; a plain
HTTP LAN address such as `http://192.168.x.x:5500` is blocked by browsers. To
use a camera from another device, configure trusted HTTPS for both the frontend
and API. The browser liveness prompt is a replay deterrent; it is not
a certified anti-spoofing system.

### Face attendance manual test table

<<<<<<< HEAD
| Check | Expected result |
| --- | --- |
| Enroll two students with consent and varied samples. Optionally grant the separate photo consent. | Both show Enrolled. Only consented display thumbnails (maximum 256 by 256 pixels and 50 KB) are stored. |
| Scan each enrolled student in an open face-enabled class session. | The correct student is marked Present or Late using server time. |
| Scan a student again in the same session. | The kiosk reports Already checked in; no second row is created. |
| Scan an unknown person. | A visible Face not recognized result appears; attendance is unchanged. |
| Show an enrolled face photo on a phone screen. | The liveness/anti-spoof check should reject it; repeat with different brightness and angles. A pass is a security limitation to record, not a reason to trust browser scores. |
| Scan after the session's late cutoff. | Attendance is marked Late. |
| Close the session with students still waiting. | They become Absent or Excused when an approved leave applies. |
| Compare reports and dashboard after closing. | Their session totals and student statuses agree. |
=======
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
>>>>>>> ac30df856360ea2a3c0ec691d42bc856251a825e
