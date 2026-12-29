# Frontend to API contract

All paths below are relative to `http://127.0.0.1:5000/api`. Protected requests
send `Authorization: Bearer <token>`. JSON endpoints send `Content-Type:
application/json`; leave attachments use a signed-in binary `PUT` request.

| Page or action | Endpoint | Method | Request body or query | Response |
| --- | --- | --- | --- | --- |
| Sign in | `/auth/login` | POST | `{ username, password }` | `{ token, refresh_token, user: { id, username, email, full_name, role } }` |
| Rotate access token | `/auth/refresh` | POST | `{ refresh_token }` | Rotated `{ token, refresh_token, user }`; old refresh token is rejected |
| Current account | `/auth/me` | GET | — | `{ user, avatar_url }` |
| Edit current account | `/auth/me` | PATCH | `{ full_name?, phone?, language? }` | Updated `{ user }` |
| Change password | `/auth/me/password` | PUT | `{ current_password, new_password }` | `{ changed: true }`; all previous tokens are revoked |
| Upload/read/remove avatar | `/auth/me/avatar` | PUT, GET, DELETE | PUT sends PNG/JPG/WebP bytes, max 2 MB | Protected image bytes or `204 No Content` |
| Sign out | `/auth/logout` | POST | `{ refresh_token? }` | `204 No Content`; access and supplied refresh token are revoked |
| Request password recovery | `/auth/forgot-password` | POST | `{ email }` | `503` until mail delivery is configured |
| Reset password | `/auth/reset-password` | POST | `{ access_token, new_password }` | `503` until mail delivery is configured |
| Daily dashboard | `/dashboard?date=YYYY-MM-DD` | GET | Optional date query | `{ date, total_students, present, absent, late, recorded, unrecorded, attendance_percentage }` |
| List/search students | `/students?search=&class_id=&membership=&page=&limit=` | GET | Optional filters | `{ items, students, total, page, limit, total_pages }` |
| Read a student | `/students/:id` | GET | ID in path | `{ student }` |
| Create/update/delete student | `/students`, `/students/:id` | POST, PUT, DELETE | Student fields: `student_id`, `full_name`, optional `gender`, `email`, `phone` | `{ student }` or `204` |
| Student report | `/reports/student/:id?from=&to=` | GET | Optional date range | `{ student, summary, history }` |
| Reports summary | `/reports?date=&from=&to=` | GET | Optional date range | `{ from, to, totals, students }` |
| CSV download | `/reports/export?date=&from=&to=` | GET | Optional date range | `text/csv` attachment |
| User list | `/users?search=&role=&is_active=&page=&limit=` | GET | Optional filters | `{ items, total, page, limit, total_pages }` |
| Create user | `/users` | POST | `{ full_name, email, password, role, student_code?, gender?, phone?, language? }` | User record without password fields |
| Update user | `/users/:id` | PUT | `{ full_name?, role?, student_code?, gender?, phone?, language? }` | Updated user record |
| Enable/disable user | `/users/:id` | PATCH | `{ is_active }` | Updated user record |
| Import users CSV | `/users/import` | POST | `{ rows: [{ full_name, email, password, role, ... }] }` | `{ created_count, failed_count, rows }` |
| Class list | `/classes?search=&page=&limit=` | GET | Optional filters | `{ items, total, page, limit, total_pages }` |
| Create class | `/classes` | POST | `{ name, subject, room, term, schedule, teacher_id? }` | Class record with teacher and student count |
| Edit/archive class | `/classes/:id` | PATCH, DELETE | Class fields for PATCH | Updated class or `204` archived |
| Class roster/available students | `/classes/:id/students?membership=enrolled|available&search=&page=&limit=` | GET | Optional roster filters | `{ items, total, page, limit, total_pages }` |
| Enroll students | `/enrollments` | POST | `{ class_id, student_ids }` | `{ enrolled_count, already_enrolled_count, failed_count, rows }` |
| Import enrollment CSV | `/enrollments/import` | POST | `{ class_id, rows: [{ student_code }] }` | Enrollment counts and row results |
| Remove enrollment | `/enrollments/:classId/:studentId` | DELETE | IDs in path | `204 No Content` |
| Enrollment records page | `/enrollments` | GET | — | `{ enrollments, items, total }` |
| Student dashboard | `/reports/student-dashboard` | GET | — | `{ student, attendance, classes, heatmap, open_sessions, minimum_attendance_rate, below_minimum }` |
| Session list | `/sessions?status=&class_id=&page=&limit=` | GET | Optional filters | `{ items, total, page, limit, total_pages }` |
| Create/edit session | `/sessions`, `/sessions/:id` | POST, PATCH | `{ class_id?, start_time, end_time, late_after_minutes, methods_enabled, require_geofence }` | Session, roster, and attendance counts |
| Start/end session | `/sessions/:id/start`, `/sessions/:id/end` | POST | — | Session detail |
| Close kiosk session | `/sessions/:id/close` | POST | — | `{ total, present, late, absent, excused }` |
| Session details/roster | `/sessions/:id`, `/sessions/:id/roster` | GET | — | Session detail with students, attendance, counts; roster adds face-data availability |
| Generate short-lived code | `/sessions/:id/generate-code` | POST | — | `{ code, expires_at }` |
| Rotate session QR | `/sessions/:id/rotate-qr` | POST | — | `{ token, expires_at }` |
| Save manual attendance | `/attendance/manual` | POST | `{ session_id, records: [{ student_id, status: P|T|U|E, note? }] }` | `{ records }` |
| Student check-in QR | `/attendance/student-qr` | GET | — | `{ student_name, student_code, expires_at, token }` |
| Student code check-in | `/attendance/check-in/code` | POST | `{ code, session_id?, latitude?, longitude? }` | `{ record, student, alreadyCheckedIn }`; accepts lowercase and dashes |
| Student session QR check-in | `/attendance/check-in/qr` | POST | `{ token, latitude?, longitude? }` | `{ record, student, alreadyCheckedIn }` |
| Staff scans student QR | `/attendance/check-in/student-qr` | POST | `{ session_id, token, latitude?, longitude? }` | `{ record, student, alreadyCheckedIn }` |
| List attendance | `/attendance?from=&to=&student_id=` | GET | Optional filters | `{ attendance }` |
| Update attendance | `/attendance/:id` | PUT | `{ status, note?, reason? }` | `{ attendance }` |
| Face enrollment status | `/face/summary`, `/face/roster`, `/face/status?student_id=` | GET | Admin summary/roster; admin may specify status student; students see their own | Counts and student face states; legacy 128-value records show Re-enroll required |
| Register/remove face data | `/face/register`, `/face/me`, `/face/:studentId` | POST, DELETE | Register: `{ consent: true, model: "human-faceres", student_id?, photo_consent?: boolean, photo_base64?: string, samples: [{ embedding: number[1024], quality }] }` (1–5 samples) | `{ student_id, registered, status, model, dim, sample_count }`; deletion result |
| Read/update/remove student display photo | `/students/:id/photo` | GET, PUT, DELETE | Authenticated and permission-scoped. PUT requires `{ photo_consent: true, photo_base64 }`; only a JPEG thumbnail up to 256 by 256 pixels and 50 KB is accepted. | GET returns the private JPEG as base64; PUT/DELETE return photo state. Remove photo does not change face data. |
| Face calibration | `/face/calibrate` | POST | Admin only: `{ class_id, samples: [{ student_id, embedding: number[1024] }, ...] }` (2–40 labeled test samples from at least two enrolled students) | Per-sample same/different similarity scores, suggested threshold, false-match count; no embeddings |
| Face check-in | `/attendance/check-in/face` | POST | `{ session_id, embedding: number[1024], model: "human-faceres", liveness: { real, live }, mode: "self" | "class", latitude?, longitude? }` | `{ student, status: "Present" | "Late", checked_in_at, score, alreadyCheckedIn }`; duplicate requests return `alreadyCheckedIn: true` |
| Staff face-match confirmation | `/attendance/check-in/face/manual-confirm` | POST | `{ session_id, student_id }` | `{ student, status, checked_in_at, alreadyCheckedIn }`; writes `face_manual_confirm` and an audit event |
| Legacy liveness challenge / kiosk exit PIN | `/face/challenges`, `/face/kiosk/verify-pin` | POST | `{ session_id }` / `{ pin }` | Challenge metadata / `{ verified: true }`; PIN needs `KIOSK_EXIT_PIN_HASH` |
| Leave request list/create | `/leave?page=&limit=`, `/leave` | GET, POST | Create: `{ class_id?, start_date, end_date, reason }` | `{ items, total, page, limit, total_pages }`; create returns request |
| Leave attachment upload/download | `/leave/:id/attachment` | PUT, GET | PUT sends file bytes with `Content-Type` and `X-File-Name` | PUT `204`; GET protected file bytes |
| Approve/reject leave | `/leave/:id/approve` or `/reject` | PATCH | `{ review_note? }` | Updated leave request |
| Settings | `/settings` | GET, PUT | School rules, geofence, notification flag, optional `logo_data` | Settings record |
| Holiday list/create/edit/delete | `/settings/holidays`, `/settings/holidays/:date` | GET, POST, PUT, DELETE | `{ date, name }` for writes | Paginated `{ items, ... }`, holiday, or `204` |
| Holiday CSV import | `/settings/holidays/import` | POST | `{ rows: [{ date, name }] }` | `{ created_count, updated_count, failed_count, rows }` |
| Notifications | `/notifications`, `/notifications/:id/read`, `/notifications/read-all`, `/notifications/:id` | GET, PATCH, DELETE | Read-all body `{}` | Own notifications with unread count; read/delete `204` |
| Audit log | `/audit-logs?actor=&action=&entity=&from=&to=&page=&limit=` | GET | Optional filters | `{ items, total, page, limit, total_pages }` |

The API validates the logged-in role and scopes teacher/student records on the
server. Check-in codes expire and failed guesses are rate-limited. Face
enrollment requires consent and can be deleted. Human FaceRes embeddings have
1024 finite values; the browser reports liveness/anti-spoof scores, but the
server cannot verify that the submitted embedding came from a real camera.
