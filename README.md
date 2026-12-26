# WorkSphere API

**Enterprise Resource & Workflow Management System — Backend Only (Node.js + Express + MongoDB)**

WorkSphere is a multi-organization backend that manages employees, departments, projects, tasks, documents, attendance, notifications, workflow automation, analytics, reports, CSV import/export, audit logs and system monitoring through REST APIs. It is designed to be consumed by a separate React frontend.

- **Base URL:** `http://localhost:3000/api/v1`
- **Tech stack:** Node.js, Express.js, MongoDB, Mongoose, JavaScript (CommonJS)
- **Supporting packages:** bcryptjs, jsonwebtoken, dotenv, cors, helmet, express-rate-limit, express-validator, multer, morgan, winston, compression, cookie-parser, uuid, csv-parser, json2csv, nodemailer, node-cron
- **Total endpoints:** 124 across 16 modules
- **Database models:** 16 Mongoose models

---

## Table of Contents

1. [Features](#features)
2. [Project Structure](#project-structure)
3. [Setup & Run](#setup--run)
4. [Environment Variables](#environment-variables)
5. [API Conventions](#api-conventions)
6. [Roles & Permissions](#roles--permissions)
7. [API Documentation](#api-documentation)
8. [Database Models](#database-models)
9. [Security & Middleware](#security--middleware)
10. [File Handling & Streams](#file-handling--streams)
11. [Background Jobs](#background-jobs)
12. [Postman Collection](#postman-collection)
13. [Testing](#testing)
14. [Implementation Report](#implementation-report)

---

## Features

- Multi-tenant organizations with strict organization isolation on every query.
- 7 roles (super_admin, org_admin, hr_manager, project_manager, department_manager, team_leader, employee) with 55 permission keys stored in MongoDB and enforced by backend middleware.
- JWT access tokens + rotating refresh tokens. Reuse of a revoked refresh token revokes the whole token family.
- Email verification, password reset, change password, login lockout after failed attempts.
- Full CRUD for organizations, users, departments, projects, tasks, comments, documents, attendance, notifications and workflows.
- Workflow engine with triggers, safe condition evaluation, whitelisted actions (no `eval`), execution history and error tracking.
- MongoDB aggregation pipelines for analytics and reports.
- Streaming CSV import (duplicate detection, per-row errors) and streaming CSV export.
- Secure file upload with Multer, MIME/extension checks, size limits and streamed downloads.
- Audit logs, entity activity logs, request logging (Morgan + Winston), system health/monitoring endpoints.
- Background jobs with node-cron: attendance absentees, task deadline reminders, scheduled workflows, cleanup.

---

## Project Structure

```
WorkSphere_API/
├── src/
│   ├── config/            database.js, environment.js, constants.js, logger.js, seed.js
│   ├── controllers/       16 controllers (auth, organization, user, department, project, task,
│   │                      document, attendance, notification, workflow, analytics, report,
│   │                      import, export, auditLog, system)
│   ├── services/          15 services with all business logic
│   ├── models/            16 Mongoose models
│   ├── routes/            16 route files + index.js
│   ├── middleware/        auth, role, permission, organization, validate, error,
│   │                      notFound, upload, rateLimit, requestLogger
│   ├── validators/        9 express-validator validator files
│   ├── utils/             ApiError, ApiResponse, asyncHandler, generateTokens, pagination,
│   │                      passwordUtils, emailUtils, fileUtils, dateUtils, accessControl,
│   │                      requestContext, slugUtils
│   ├── streams/           csvRead.stream, csvWrite.stream, fileDownload.stream, streamUtils
│   ├── jobs/              attendance.job, notification.job, workflow.job, cleanup.job
│   ├── uploads/           documents/, profiles/, temporary/ (runtime file storage)
│   ├── logs/              app.log, error.log, emails.log (runtime logs)
│   ├── app.js
│   └── server.js
├── scripts/               seed.js, setup-env.js, generate-postman.js, start-local-mongodb.js, smoke-http.js
├── tests/                 auth, organization, user, department, project, task, integration/
├── postman/               WorkSphere.postman_collection.json
├── .env                   Local environment (generated secrets, not committed)
├── .env.example           Template with all variables
├── .gitignore
├── package.json
└── README.md
```

---

## Setup & Run

Prerequisites: Node.js 18+ and a MongoDB deployment (local MongoDB or MongoDB Atlas).

```bash
# 1. Install dependencies
npm install

# 2. Configure environment (existing .env is preserved; missing keys are added with random secrets)
node scripts/setup-env.js
# Edit .env and set MONGODB_URI. View it to get SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD.

# 3. Start local MongoDB (skip if your MONGODB_URI points to another running instance)
npm run mongo:start

# 4. Seed roles, permissions and super admin (also happens automatically on server start)
npm run seed

# 5. Start the server
npm start          # production-style start
npm run dev        # nodemon

# 6. Run the test suite (in-memory MongoDB, no Atlas needed)
npm test

# 7. Smoke-test the running API over HTTP
node scripts/smoke-http.js

# 8. Regenerate the Postman collection (only if routes change)
node scripts/generate-postman.js
```

Health check: `GET http://localhost:3000/api/v1/system/health`

> Note: `.env` in this workspace was configured with random `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` and a random super admin password so that no real credentials are hardcoded. It now points to a persistent local MongoDB at `mongodb://127.0.0.1:27017/worksphere`; start it with `npm run mongo:start`. Data is stored in `.mongodb-data/` and logs in `.mongodb-logs/` (both gitignored). The original Atlas URI is kept as a comment in `.env` because its SRV DNS is unreachable from this machine. Open `.env` to read the super admin values for Postman login.

---

## Environment Variables

See `.env.example` for the full list with comments.

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime mode (`test` disables rate limits and morgan logs) |
| `PORT` | `3000` | HTTP port |
| `API_PREFIX` | `/api/v1` | Base path for all routes |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/worksphere` | MongoDB connection string (required) |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | required in production | Signing secrets |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_DAYS` | `15m` / `7` | Token lifetimes |
| `AUTH_MAX_LOGIN_ATTEMPTS` / `AUTH_LOCKOUT_MINUTES` | `5` / `15` | Failed login lockout threshold and duration |
| `BCRYPT_SALT_ROUNDS` | `10` | Password hashing cost |
| `CORS_ORIGINS` | `http://localhost:5173` | Allowed frontend origins (comma separated) |
| `COOKIE_SECURE` / `COOKIE_SAME_SITE` | `false` / `lax` | Auth cookie flags |
| `RATE_LIMIT_*`, `AUTH_RATE_LIMIT_MAX` | enabled | Rate limiting |
| `UPLOAD_DIR`, `MAX_FILE_SIZE_MB`, `MAX_CSV_SIZE_MB` | `src/uploads`, 10, 20 | File upload settings |
| `SMTP_HOST/PORT/USER/PASS`, `EMAIL_FROM` | empty | SMTP; when empty, emails are written to `src/logs/emails.log` |
| `ATTENDANCE_TIMEZONE`, `STANDARD_WORK_START/END`, `LATE_GRACE_MINUTES`, `STANDARD_WORK_MINUTES` | UTC, 09:00, 18:00, 15, 480 | Attendance rules |
| `ENABLE_CRON`, `CRON_*` | enabled | Background job schedules |
| `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` | — | Bootstrap super admin on startup/seed |

---

## API Conventions

- **Request format:** JSON (`Content-Type: application/json`), except uploads which use `multipart/form-data` with field `file`.
- **Authentication:** `Authorization: Bearer <accessToken>`. Tokens are also set as httpOnly cookies (`worksphere_access_token`, `worksphere_refresh_token`). Refresh token can be sent in body `refreshToken` or the cookie.
- **Organization context:** non-super-admin users always operate on their own organization. Super admins can target an organization with header `x-organization-id` or query/body `organizationId`; without it they operate globally on list endpoints.
- **Success response:**
  ```json
  { "success": true, "message": "Operation successful", "data": {}, "meta": { "total": 1, "page": 1, "limit": 10, "totalPages": 1 } }
  ```
  (`meta` is present on list endpoints.)
- **Error response:**
  ```json
  { "success": false, "code": "VALIDATION_FAILED", "message": "Validation failed", "errors": [{ "field": "email", "message": "Valid email is required", "location": "body" }] }
  ```
- **Pagination query:** `page` (default 1), `limit` (default 10, max 100), `sortBy`, `sortOrder` (`asc` | `desc`).
- **Status codes:** 200 OK, 201 Created, 400 validation/bad request, 401 unauthenticated/invalid token, 403 forbidden/permission denied, 404 not found/out of organization, 409 duplicate/conflict, 429 rate limited, 500 server error (no stack traces in responses).

## Roles & Permissions

Every role is stored in the `roles` collection with its permission keys. Permission checks run on the backend (`requirePermission` middleware + resource-level checks in services). `super_admin` holds `*` (all permissions).

| Role | Key permissions |
| --- | --- |
| `super_admin` | All permissions (`*`), creates/deletes organizations, system monitoring |
| `org_admin` | All organization permissions except create/delete organization and system monitoring |
| `hr_manager` | user:create/read/update/assign_department, department:read/update, attendance:*, document:*, project:read, task:read, workflow:read, analytics:read, report:read, import:data, export:data, notification:create/read/delete |
| `project_manager` | project:*, task:*, document:*, workflow:create/read/update/delete/execute, attendance:checkin/read/report, user:read, department:read, notification:create/read/delete, analytics:read, report:read, export:data |
| `department_manager` | department:read/update, project:create/read/update/manage_members, task:*, document:upload/read/download/update, attendance:checkin/read/report, workflow:read/execute, user:read, notification:create/read/delete, analytics:read, report:read, export:data |
| `team_leader` | project:read, task:create/read/update/assign/comment, document:upload/read/download, attendance:checkin/read, workflow:read, analytics:read, report:read, user:read, department:read, notification:read |
| `employee` | project:read, task:read/update/comment, document:upload/read/download, attendance:checkin, notification:read, organization:read |

Resource-level rules enforced in services:

- Employees see only projects they manage/belong to and tasks they are assigned to or reported.
- Employees can update only `status`, `loggedHours` and `description` on their own tasks; reassigning/deleting requires task management rights.
- Project managers manage only projects where they are the manager or creator; team leaders can manage tasks in projects they belong to.
- Department managers manage only their own department and resources in it.
- Users can read/update their own profile, projects, tasks, activity and notifications; other records require permissions.
- Role assignment follows a privilege hierarchy: org admins cannot create/assign `super_admin`; HR managers cannot assign roles.
- Private documents are visible only to their uploader (and admins); project documents require project access.
- Super admins bypass organization restrictions only when they explicitly select an organization with `x-organization-id`/`organizationId`.

## API Documentation

All endpoints below are prefixed with `/api/v1`. `Auth` means `Authorization: Bearer <accessToken>` is required. Every authenticated request with resource access is also checked for organization isolation.

### Common Error Responses

| Status | When |
| --- | --- |
| 400 | Validation failed, invalid ObjectId, bad date/number, malformed JSON, invalid file type |
| 401 | Missing/expired/invalid token, wrong password, revoked refresh token |
| 403 | Missing permission, role not allowed, cross-organization header, resource not accessible to the user |
| 404 | Resource not found or belongs to another organization |
| 409 | Duplicate unique value (email per org, project code, department code, check-in twice, etc.) |
| 429 | Rate limit or account lockout |
| 500 | Unexpected server error (details only in server logs) |

### 1. System APIs

| Method | URL | Purpose | Auth / Permission | Query | Success Data |
| --- | --- | --- | --- | --- | --- |
| GET | `/system/health` | Liveness + DB connection check | Public | — | `{status, uptimeSeconds, database, timestamp}` (503 when DB down) |
| GET | `/system/status` | App, DB, memory, CPU, cron status | Auth + `system:read` (super_admin) | — | `{application, database, memory, system, cron}` |
| GET | `/system/database-status` | DB connection, latency, collection list | Auth + `system:read` | — | `{connected, readyState, databaseName, host, latencyMs, collections, transactionSupport}` |
| GET | `/system/logs` | Tail application logs (redacted) | Auth + `system:read` | `level=app\|error\|emails`, `lines<=1000` | `{level, file, date, count, entries}` |

### 2. Authentication APIs

| Method | URL | Purpose | Auth | Body | Success Data |
| --- | --- | --- | --- | --- | --- |
| POST | `/auth/register` | Register. With `organizationName` creates a new organization and makes the user `org_admin`. With `organizationId`/`organizationSlug` joins an existing org as `employee` (requires `allowSelfRegistration`). | Public (rate limited) | `firstName, lastName, email, password`, optional `organizationName`, `organizationId`, `organizationSlug`, `phone`, `designation` | `{user, organization, accessToken, refreshToken, refreshExpiresAt}` + cookies |
| POST | `/auth/login` | Login with email + password. Lockout after 5 failed attempts for 15 minutes. | Public (rate limited) | `email, password`, optional `organizationId`/`organizationSlug` when email exists in multiple orgs | `{user, accessToken, refreshToken, refreshExpiresAt}` |
| POST | `/auth/logout` | Revoke supplied refresh token (or all user tokens if none supplied) | Optional Auth | optional `refreshToken` | `{loggedOut: true}` |
| POST | `/auth/refresh-token` | Rotate refresh token, issue new access token. Reuse of revoked token revokes the token family. | Public (token in body/cookie) | `refreshToken` | `{user, accessToken, refreshToken, refreshExpiresAt}` |
| POST | `/auth/forgot-password` | Send password reset link (always returns generic success) | Public (rate limited) | `email`, optional org selector | `{message}` |
| POST | `/auth/reset-password` | Reset password with emailed token, revokes sessions | Public (rate limited) | `token, password` | `{message}` |
| POST | `/auth/change-password` | Change password for logged-in user, revokes sessions | Auth | `currentPassword, newPassword` | `{message}` |
| POST | `/auth/verify-email` | Verify email with emailed token | Public | `token` | `{message}` |
| POST | `/auth/resend-verification` | Resend verification email | Auth | — | `{message}` |
| GET | `/auth/me` | Current user, role, permissions, organization, department | Auth | — | `{user, role, permissions}` |

### 3. Organization APIs

| Method | URL | Purpose | Auth / Permission | Body / Query |
| --- | --- | --- | --- | --- |
| POST | `/organizations` | Create organization | Auth + `organization:create` (super_admin) | Body: `name`, optional `slug,email,phone,address,city,state,country,postalCode,website,logoUrl,industry,status,settings` |
| GET | `/organizations` | List organizations (super admin sees all; others see own) | Auth + `organization:read` | Query: `page,limit,status,search,sortBy,sortOrder` |
| GET | `/organizations/:id` | Get organization with user/department/project counts | Auth + `organization:read` | — |
| PATCH | `/organizations/:id` | Update organization (super admin any; org admin own) | Auth + `organization:update` | Body: same fields as create (slug change super_admin only) |
| DELETE | `/organizations/:id` | Soft-delete organization, suspend users, revoke tokens | Auth + `organization:delete` (super_admin) | — |
| GET | `/organizations/:id/settings` | Get organization settings | Auth + `organization:settings` | — |
| PATCH | `/organizations/:id/settings` | Merge settings (`timezone,workingHours,workingDays,lateGraceMinutes,halfDayMinutes,currency,dateFormat,allowSelfRegistration,notifications,features,maxUsers`) | Auth + `organization:settings` | Body: partial settings object |

### 4. User Management APIs

| Method | URL | Purpose | Auth / Permission | Body / Query |
| --- | --- | --- | --- | --- |
| POST | `/users` | Create employee/user in current organization | Auth + `user:create` (+ `user:assign_role` for non-employee roles) | Body: `firstName,lastName,email,password`, optional `role,department,manager,status,employeeId,designation,phone,dateOfJoining,dateOfBirth,gender` |
| GET | `/users` | List users with search/filter/pagination | Auth + `user:read` | Query: `page,limit,role,status,department,search,sortBy,sortOrder` |
| GET | `/users/:id` | Get user (self allowed without `user:read`) | Auth; self or `user:read` | — |
| PATCH | `/users/:id` | Update user (self: profile fields only; others: full fields with `user:update`) | Auth; self or `user:update` | Body: any updatable user field, `preferences` |
| DELETE | `/users/:id` | Soft-delete user, revoke tokens, remove from projects | Auth + `user:delete` | — |
| PATCH | `/users/:id/role` | Assign role (hierarchy enforced) | Auth + `user:assign_role` | Body: `role` |
| PATCH | `/users/:id/status` | Activate/deactivate/suspend user (non-active revokes tokens) | Auth + `user:update` | Body: `status` = `active\|inactive\|suspended` |
| PATCH | `/users/:id/department` | Assign/clear department | Auth + `user:assign_department` | Body: `department` (ObjectId or null) |
| GET | `/users/:id/projects` | Projects of user (visible to requester) | Auth; self or `user:read` | Query: `page,limit` |
| GET | `/users/:id/tasks` | Tasks assigned to / reported by user | Auth; self or `user:read` | Query: `page,limit,status,priority,project` |
| GET | `/users/:id/activity` | Activity logs performed by or on the user | Auth; self or `user:read`/`audit:read` | Query: `page,limit,entityType,action` |

### 5. Department APIs

| Method | URL | Purpose | Auth / Permission | Body / Query |
| --- | --- | --- | --- | --- |
| POST | `/departments` | Create department (unique name + code per org) | Auth + `department:create` | Body: `name,code`, optional `description,manager,parentDepartment,status,location,budget` |
| GET | `/departments` | List departments with employee/project counts | Auth + `department:read` | Query: `page,limit,status,manager,search` |
| GET | `/departments/:id` | Get department with stats | Auth + `department:read` | — |
| PATCH | `/departments/:id` | Update department (department managers only their own) | Auth + `department:update` | Body: updatable department fields |
| DELETE | `/departments/:id` | Soft-delete, unassign users/projects/parents | Auth + `department:delete` | — |
| PATCH | `/departments/:id/manager` | Assign/clear manager, notify manager | Auth + `department:assign_manager` | Body: `manager` (ObjectId or null) |
| GET | `/departments/:id/employees` | List employees in department | Auth + `department:read` | Query: `page,limit,status,role,search` |
| GET | `/departments/:id/projects` | List visible projects in department | Auth + `department:read` | Query: `page,limit,status,priority` |
| GET | `/departments/:id/statistics` | Aggregated employees/projects/tasks/attendance stats | Auth + `department:read` | — |

### 6. Project APIs

| Method | URL | Purpose | Auth / Permission | Body / Query |
| --- | --- | --- | --- | --- |
| POST | `/projects` | Create project (manager defaults to creator, added to members) | Auth + `project:create` | Body: `name,code`, optional `description,manager,department,members,status,priority,startDate,endDate,budget,tags` |
| GET | `/projects` | List projects visible to the user | Auth + `project:read` | Query: `page,limit,status,priority,department,manager,search,isArchived` |
| GET | `/projects/:id` | Get project details | Auth + `project:read` + project access | — |
| PATCH | `/projects/:id` | Update project, recalculates completion state | Auth + `project:update` + manage access | Body: updatable fields (manager transfer limited to admins/department managers) |
| DELETE | `/projects/:id` | Soft-delete project and its tasks | Auth + `project:delete` + manage access | — |
| PATCH | `/projects/:id/status` | Change status (`planning,active,on_hold,completed,cancelled`), notifies members, triggers workflow events | Auth + `project:update` + manage access | Body: `status` |
| POST | `/projects/:id/members` | Add one or many members | Auth + `project:manage_members` + manage access | Body: `userId` or `userIds[]` |
| DELETE | `/projects/:id/members/:userId` | Remove member (manager cannot be removed) | Auth + `project:manage_members` + manage access | — |
| GET | `/projects/:id/members` | List members | Auth + `project:read` + project access | — |
| GET | `/projects/:id/tasks` | List tasks of project | Auth + `project:read` + project access | Query: `page,limit,status,priority,assignee,search` |
| GET | `/projects/:id/activity` | Project and project-task activity logs | Auth + `project:read` + project access | Query: `page,limit` |

### 7. Task APIs

| Method | URL | Purpose | Auth / Permission | Body / Query |
| --- | --- | --- | --- | --- |
| POST | `/tasks` | Create task in a project (assignee auto-added to members, notifications + workflow events) | Auth + `task:create` + project role check | Body: `project,title`, optional `description,assignee,status,priority,startDate,dueDate,estimatedHours,loggedHours,tags,parentTask,position` |
| GET | `/tasks` | List tasks visible to user with filters | Auth + `task:read` | Query: `page,limit,project,status,priority,assignee,department,search,overdue,startDate,endDate` |
| GET | `/tasks/:id` | Get task | Auth + `task:read` + task access | — |
| PATCH | `/tasks/:id` | Update task. Assignees may update only `status,loggedHours,description`; managers all fields. Recalculates project progress. | Auth + `task:update` + task access | Body: updatable task fields |
| DELETE | `/tasks/:id` | Soft-delete task + comments, recalculate progress | Auth + `task:delete` + manage access | — |
| PATCH | `/tasks/:id/status` | Update status (`todo,in_progress,in_review,done`); sets `completedAt`, triggers workflows | Auth + `task:update` + (assignee or manager) | Body: `status` |
| PATCH | `/tasks/:id/assign` | Assign/unassign task, notify assignee, trigger `task.assigned` | Auth + `task:assign` + manage access | Body: `assignee` (ObjectId or null) |
| PATCH | `/tasks/:id/priority` | Update priority (`low,medium,high,urgent`) | Auth + `task:update` + manage access | Body: `priority` |
| POST | `/tasks/:id/comments` | Add comment, notify assignee/reporter/mentions | Auth + `task:comment` + task access | Body: `content`, optional `parentComment,mentions[]` |
| GET | `/tasks/:id/comments` | List comments (oldest first) | Auth + `task:read` + task access | Query: `page,limit,parentComment` |
| PATCH | `/tasks/:id/comments/:commentId` | Edit own comment (admins may edit any) | Auth + `task:comment` | Body: `content` |
| DELETE | `/tasks/:id/comments/:commentId` | Soft-delete own comment or as task manager/admin | Auth + `task:comment` | — |
| GET | `/tasks/:id/activity` | Task activity log | Auth + `task:read` + task access | Query: `page,limit` |

### 8. Document APIs

| Method | URL | Purpose | Auth / Permission | Body / Query |
| --- | --- | --- | --- | --- |
| POST | `/documents/upload` | Upload file (multipart, field `file`; allowed PDF/DOC/DOCX/XLS/XLSX/PPT/PPTX/TXT/CSV/PNG/JPG/JPEG/GIF/WEBP/ZIP, max 10 MB). Moves file from temp to documents storage. | Auth + `document:upload` + project access if `project` given | Multipart: `file`, optional `title,description,category,visibility,project,task` |
| GET | `/documents` | List accessible documents | Auth + `document:read` | Query: `page,limit,project,task,category,visibility,uploadedBy,search` |
| GET | `/documents/:id` | Get document metadata | Auth + `document:read` + document access | — |
| GET | `/documents/:id/download` | Stream file download (increments `downloadCount`) | Auth + `document:download` + document access | — |
| PATCH | `/documents/:id` | Update metadata (uploader, admin or project manager) | Auth + `document:update` | Body: `title,description,category,visibility,status,project` |
| DELETE | `/documents/:id` | Soft-delete metadata and remove stored file | Auth + `document:delete` | — |
| GET | `/projects/:id/documents` | List documents of a project | Auth + `document:read` + project access | Query: `page,limit,category,search` |

### 9. Attendance APIs

| Method | URL | Purpose | Auth / Permission | Body / Query |
| --- | --- | --- | --- | --- |
| GET | `/attendance/today` | Today's attendance state for the current user: `{ record | null, canCheckIn, canCheckOut }` | Auth | — |
| POST | `/attendance/check-in` | Check in for today (UTC date). Detects late arrival using org working hours + grace. Duplicate check-in → 409. | Auth + `attendance:checkin` | Body: optional `location,notes` |
| POST | `/attendance/check-out` | Check out, compute `workedMinutes`, `overtimeMinutes`, half-day. Duplicate → 409. | Auth + `attendance:checkin` | Body: optional `notes` |
| GET | `/attendance` | List attendance (admins/HR all; dept manager own department; others forbidden) | Auth + `attendance:read` | Query: `page,limit,user,status,department,startDate,endDate` |
| GET | `/attendance/me` | Own attendance records | Auth | Query: `page,limit,startDate,endDate,status` |
| GET | `/attendance/:id` | Get record (owner, admin, HR or dept manager of employee) | Auth | — |
| PATCH | `/attendance/:id` | Regularize/update record (recomputes hours) | Auth + `attendance:update` | Body: `checkIn,checkOut,status,notes,location,isRegularized` |
| GET | `/attendance/reports/daily` | Daily summary + records | Auth + `attendance:report` | Query: `date,department` |
| GET | `/attendance/reports/monthly` | Per-employee monthly aggregation | Auth + `attendance:report` | Query: `month=YYYY-MM` or `year`, `user,department` |
| GET | `/attendance/employee/:userId` | Attendance records + summary for one employee | Auth (self or admin/HR/dept manager) | Query: `page,limit,startDate,endDate` |

### 10. Notification APIs

| Method | URL | Purpose | Auth / Permission | Body / Query |
| --- | --- | --- | --- | --- |
| POST | `/notifications` | Create notification for a user in org | Auth + `notification:create` | Body: `recipient,title,message`, optional `type,priority,relatedModel,relatedId,actionUrl` |
| GET | `/notifications` | List own notifications + unread count | Auth + `notification:read` | Query: `page,limit,isRead,type,search` |
| GET | `/notifications/unread` | List own unread notifications | Auth + `notification:read` | Query: `page,limit,type` |
| GET | `/notifications/:id` | Get own notification | Auth + `notification:read` | — |
| PATCH | `/notifications/:id/read` | Mark own notification read | Auth + `notification:read` | — |
| PATCH | `/notifications/read-all` | Mark all own notifications read | Auth + `notification:read` | — |
| DELETE | `/notifications/:id` | Soft-delete own notification | Auth | — |

### 11. Workflow APIs

| Method | URL | Purpose | Auth / Permission | Body / Query |
| --- | --- | --- | --- | --- |
| POST | `/workflows` | Create workflow (starts as `draft`; trigger/actions validated) | Auth + `workflow:create` | Body: `name`, `trigger{type,conditions[],config}`, `actions[{type,order,config,stopOnError}]`, optional `description` |
| GET | `/workflows` | List workflows | Auth + `workflow:read` | Query: `page,limit,status,triggerType,search` |
| GET | `/workflows/:id` | Get workflow | Auth + `workflow:read` | — |
| PATCH | `/workflows/:id` | Update workflow (only draft/inactive) | Auth + `workflow:update` | Body: `name,description,trigger,actions` |
| DELETE | `/workflows/:id` | Soft-delete workflow | Auth + `workflow:delete` | — |
| POST | `/workflows/:id/activate` | Activate (requires ≥1 action and valid config) | Auth + `workflow:update` | — |
| POST | `/workflows/:id/deactivate` | Deactivate | Auth + `workflow:update` | — |
| POST | `/workflows/:id/execute` | Execute active workflow manually; loads entity data for conditions/templates | Auth + `workflow:execute` | Body: optional `{entityType: Task\|Project\|User\|Document\|Attendance, entityId, input}` |
| GET | `/workflows/:id/executions` | Execution history | Auth + `workflow:read` | Query: `page,limit,status` |
| GET | `/workflows/:id/executions/:executionId` | Execution details with per-action steps | Auth + `workflow:read` | — |

Trigger types: `task.created`, `task.assigned`, `task.status_changed`, `task.completed`, `task.overdue`, `project.created`, `project.status_changed`, `project.completed`, `project.member_added`, `attendance.checked_in`, `attendance.checked_out`, `user.created`, `document.uploaded`, `manual`, `scheduled` (needs `trigger.config.cron`).

Action types (whitelisted, no arbitrary code): `send_notification`, `send_email`, `assign_task`, `update_task_status`, `update_task_priority`, `update_project_status`, `log_activity`. Conditions use `{field, operator, value}` with operators `eq,ne,gt,gte,lt,lte,in,contains,exists` over dotted paths such as `task.priority`. Message templates use `{{path}}` placeholders.

### 12. Analytics APIs

All analytics endpoints require Auth + `analytics:read`. Non-admin roles are scoped automatically (department managers to their department, others to their own attendance).

| Method | URL | Purpose | Query |
| --- | --- | --- | --- |
| GET | `/analytics/dashboard` | Counts and summaries for employees, departments, projects, tasks, today's attendance, workflows, recent activity | — |
| GET | `/analytics/employees` | Totals, by role, by status, by department, joinings by month (last 12 months) | `department,startDate,endDate` |
| GET | `/analytics/departments` | Per-department employees, projects, average progress, budgets, task completion | — |
| GET | `/analytics/projects` | By status/priority, average progress, budget, top and overdue projects | `department,startDate,endDate` |
| GET | `/analytics/tasks` | By status/priority, completion rate, overdue, 14-day trend, top projects, average completion hours | `project,department,startDate,endDate` |
| GET | `/analytics/attendance` | By status, average worked hours, overtime, late records, daily trend, top late employees | `startDate,endDate,department,user` |
| GET | `/analytics/workflows` | Workflow counts, execution statuses, success rate, average duration, top workflows, recent executions | `startDate,endDate` |

### 13. Report APIs

All report endpoints require Auth + `report:read`. Default response is JSON `{title, generatedAt, filters, summary, records, meta}`. Add `?format=csv` to stream the full report as CSV (`Content-Type: text/csv`, `Content-Disposition: attachment`).

| Method | URL | Report | Query |
| --- | --- | --- | --- |
| GET | `/reports/employees` | Employee report: summary by role/status/department + records | `format,page,limit,department,role,status,search,startDate,endDate` |
| GET | `/reports/departments` | Department report with employee/project counts and budgets | `format,page,limit,status,search` |
| GET | `/reports/projects` | Project report with status, progress, budget summary | `format,page,limit,status,priority,department,manager,search,startDate,endDate` |
| GET | `/reports/tasks` | Task report with completion rate, overdue, hours summary | `format,page,limit,status,priority,project,assignee,department,search,startDate,endDate,dueFrom,dueTo` |
| GET | `/reports/attendance` | Attendance report with status counts, worked/overtime hours | `format,page,limit,status,user,department,startDate,endDate` |
| GET | `/reports/workflows` | Workflow report with execution counts and success rate | `format,page,limit,status,triggerType,search,startDate,endDate` |

### 14. Import & Export APIs

**Import** (Auth + `import:data`, choose organization with header/query; multipart form-data, field `file`, `.csv` only, max 20 MB). Processing is row-by-row streaming; duplicates are skipped, invalid rows are reported in `errors` (row number + message, max 100 entries), and the temporary upload is deleted after import.

| Method | URL | Expected CSV columns (header is normalized: `firstName` → `first_name`) |
| --- | --- | --- |
| POST | `/import/employees` | `firstName,lastName,email,role,department,designation,phone,employeeId,status,date_of_joining,gender,password` — `department` is name/code/id; duplicate email or employeeId in org is skipped; password is generated when absent |
| POST | `/import/departments` | `name,code,description,manager_email,status,location,budget,parent_department` — duplicates by name or code skipped |
| POST | `/import/projects` | `name,code,manager_email,department,status,priority,start_date,end_date,budget,member_emails,tags` — duplicate code skipped; `member_emails` separated by `;` or `,` |
| POST | `/import/tasks` | `project_code,title,description,assignee_email,status,priority,start_date,due_date,estimated_hours,logged_hours,tags` — duplicate `title` inside the same project skipped |

Success data: `{entity, totalRows, created, skipped, failed, errors:[{row, message}]}`.

**Export** (Auth + `export:data`). Streams all matching rows as CSV in batches of 500 using `Readable.from(asyncGenerator)` → CSV transform → response with backpressure. Filters follow list endpoints (`search,status,role,department,project,assignee,user,priority,startDate,endDate`).

| Method | URL | File |
| --- | --- | --- |
| GET | `/export/employees` | `employees-<time>.csv` |
| GET | `/export/departments` | `departments-<time>.csv` |
| GET | `/export/projects` | `projects-<time>.csv` |
| GET | `/export/tasks` | `tasks-<time>.csv` |
| GET | `/export/attendance` | `attendance-<time>.csv` |

### 15. Audit Log APIs

| Method | URL | Purpose | Auth / Permission | Query |
| --- | --- | --- | --- | --- |
| GET | `/audit-logs` | Paginated audit trail | Auth + `audit:read` | `page,limit,user,action,resource,resourceId,success,startDate,endDate,search` |
| GET | `/audit-logs/:id` | Single audit entry | Auth + `audit:read` | — |
| GET | `/activity-logs` | Entity activity timeline | Auth + `audit:read` | `page,limit,user,action,entityType,entityId,startDate,endDate,search` |
| GET | `/users/:id/audit-logs` | Audit history of a user | Auth; self or `audit:read` | `page,limit,action,startDate,endDate` |

---

## Database Models

All models use timestamps, indexes and ObjectId references. Organization-owned collections always include `organization` and every query filters on it.

| Model | Key fields | Indexes / constraints |
| --- | --- | --- |
| `Organization` | name, slug, contact fields, status, `settings` (timezone, workingHours, workingDays, lateGraceMinutes, halfDayMinutes, currency, allowSelfRegistration, notifications, features, maxUsers), createdBy, soft delete | unique `slug`; text index on `name` |
| `User` | organization, firstName, lastName, email, password (hashed, select:false), role, department, manager, designation, employeeId, status, email verification / password reset hashed tokens + expiry, passwordChangedAt, lastLogin, preferences, soft delete | unique `{organization,email}`; partial unique `{organization,employeeId}`; text search |
| `Role` | name (enum of 7 roles), label, description, permissions[] | unique `name` |
| `Permission` | key, module, description | unique `key` |
| `Department` | organization, name, code, description, manager, parentDepartment, status, budget | unique `{organization,name}` and `{organization,code}` |
| `Project` | organization, name, code, manager, department, members[], status, priority, dates, progress, budget, tags, createdBy, soft delete | unique `{organization,code}`; indexes on status/department/members |
| `Task` | organization, project, title, description, assignee, reporter, department, status, priority, dates, completedAt, hours, tags, parentTask, position, commentCount, virtual `isOverdue`, soft delete | indexes on project/assignee/dueDate/status; text search |
| `Comment` | organization, task, author, content, mentions[], parentComment, isEdited, soft delete | index `{organization,task,createdAt}` |
| `Document` | organization, project, task, uploadedBy, title, originalName, storedName, relativePath, mimeType, size, category, visibility, version, downloadCount, status, soft delete | indexes on project/uploader/category; text search |
| `Attendance` | organization, user, date, dateKey (`YYYY-MM-DD`), checkIn, checkOut, status, workedMinutes, overtimeMinutes, lateMinutes, notes, IPs, regularizedBy | unique `{organization,user,dateKey}`; index on date/status |
| `Notification` | organization, recipient, sender, title, message, type, priority, relatedModel/relatedId, actionUrl, isRead, readAt, soft delete | index `{organization,recipient,isRead,createdAt}` |
| `Workflow` | organization, name, description, trigger{type,conditions[],config}, actions[{type,order,config,stopOnError}], status, execution counters, soft delete | unique `{organization,name}`; index on trigger type/status |
| `WorkflowExecution` | organization, workflow, triggerType, triggeredBy, entityType/entityId, status, input, steps[], error, durationMs | indexes on workflow/status |
| `RefreshToken` | user, organization, tokenHash (sha256), expiresAt, revokedAt, replacedByTokenHash, userAgent, ipAddress | unique `tokenHash`; TTL index on `expiresAt` |
| `AuditLog` | organization, user, userEmail, userRole, action, resource, resourceId, method, path, statusCode, success, changes, message, IP, userAgent | indexes on org/user/action/resource |
| `ActivityLog` | organization, user, action, entityType, entityId, description, metadata, ipAddress | indexes on org/entity/user |

Multi-document operations (registration creating organization + admin, organization deletion) use `runInTransaction` which uses MongoDB transactions when the deployment is a replica set/Atlas and falls back to a plain operation on standalone deployments.

## Security & Middleware

| Middleware | File | Behaviour |
| --- | --- | --- |
| Authentication | `middleware/auth.middleware.js` | Verifies Bearer/cookie access JWT, loads the user, checks active status and organization status, rejects tokens issued before a password change |
| Role authorization | `middleware/role.middleware.js` | `authorize(...roles)` helper (super_admin always allowed) |
| Permission authorization | `middleware/permission.middleware.js` | Loads role permissions from MongoDB with a 60s cache; `requirePermission` (all keys) and `requireAnyPermission` (any key) |
| Organization isolation | `middleware/organization.middleware.js` | Resolves target organization from `x-organization-id`/`organizationId`; non-super-admins are pinned to their own org and receive 403 on cross-org requests; helpers `requireOrganization`, `orgScope`, `assertSameOrganization` |
| Validation | `middleware/validate.middleware.js` | Runs express-validator chains and returns structured `errors`; global `sanitizeInput` strips `$` and dotted keys from body/query/params to block NoSQL injection |
| Error handling | `middleware/error.middleware.js` | Central handler converting ApiError, Mongoose ValidationError/CastError/duplicate keys, Multer errors, body-parse errors, JWT errors into safe JSON; stack traces only in logs |
| Not found | `middleware/notFound.middleware.js` | Standard 404 JSON for unknown routes |
| Upload | `middleware/upload.middleware.js` | Multer disk storage in `uploads/temporary` (documents, CSV) or `uploads/profiles`; extension + MIME checks; size limits; removes file on error |
| Rate limiting | `middleware/rateLimit.middleware.js` | General limiter + stricter auth limiter with JSON 429 responses; disabled in test mode |
| Request logging | `middleware/requestLogger.middleware.js` | Adds `X-Request-Id`, Morgan logging to Winston `http` level |

Other security measures: Helmet headers, configurable CORS, bcrypt password hashing (pre-save hook), passwords/tokens excluded from serialization, hashed refresh tokens and reset tokens, refresh-token reuse detection, account lockout after 5 failed attempts, email enumeration protection, generic 500 messages in production, dotenv configuration with production checks for JWT secrets, no hardcoded credentials.

## File Handling & Streams

- Uploaded documents are stored under `src/uploads/documents` (or `UPLOAD_DIR`), metadata in MongoDB (`Document`), original names sanitized, stored names random UUID-based.
- Downloads stream from disk with `fs.createReadStream` through `stream.pipeline` to the response (`streams/fileDownload.stream.js`), with `Content-Disposition`, `X-Content-Type-Options: nosniff` and stream destruction on client disconnect.
- CSV import reads the uploaded file with `fs.createReadStream` → `csv-parser` → async row-processing Transform (`streams/csvRead.stream.js`), so rows are processed one at a time with backpressure and never loaded fully into memory.
- CSV export uses an async generator that fetches batches of 500 rows with `skip/limit` and pipes them through a CSV `Transform` to the response (`streams/csvWrite.stream.js`, `services/export.service.js`).
- Reports with `format=csv` stream rows through the same CSV transform.

## Background Jobs

Started from `src/server.js` when `ENABLE_CRON=true` (validated cron expressions, graceful shutdown stops them):

| Job | Schedule var (default) | Function |
| --- | --- | --- |
| Attendance | `CRON_ATTENDANCE_ABSENT` (`0 23 * * *`) | `markAbsenteesForDate` – inserts `absent` records for active employees without attendance on working days |
| Notification | `CRON_TASK_REMINDERS` (`0 8 * * *`) | Reminds assignees about overdue tasks and tasks due within 24 hours |
| Workflow | `CRON_WORKFLOW_SCHEDULES` (`* * * * *`) | Executes active `scheduled` workflows whose cron matches the current minute |
| Cleanup | `CRON_CLEANUP` (`0 3 * * *`) | Removes expired/old refresh tokens, old soft-deleted notifications, old audit logs and stale temporary uploads |

## Postman Collection

`postman/WorkSphere.postman_collection.json` (16 folders, 124 requests) is generated by `scripts/generate-postman.js`.

- Collection variables: `baseUrl`, `accessToken`, `refreshToken`, `organizationId`, and id variables (`userId`, `departmentId`, `projectId`, `taskId`, `commentId`, `documentId`, `attendanceId`, `notificationId`, `workflowId`, `executionId`, `auditLogId`).
- Requests use inherited Bearer auth with `{{accessToken}}`. Login/Register (and Refresh) save `accessToken`, `refreshToken` and (when returned) `organizationId` in test scripts. Create requests save their `_id` into the matching variable.
- Recommended order: **Auth > Login** (use `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` from `.env` for the super admin, or **Register** to create an org admin) → Organizations → Departments → Users → Projects → Tasks → remaining folders.
- For super admin requests on org-scoped routes, set header `x-organization-id: {{organizationId}}`.
- Upload requests need a local file selected in Postman's form-data body.

## Testing

```bash
npm test
```

- Runner: Node.js built-in test runner (`node:test`) + Supertest + `mongodb-memory-server` (a real local MongoDB process is started for each test file, so no external database is needed).
- Test files: `tests/auth.test.js`, `tests/organization.test.js`, `tests/user.test.js`, `tests/department.test.js`, `tests/project.test.js`, `tests/task.test.js`, `tests/integration/workspace.test.js`, `tests/integration/data.test.js`, `tests/integration/hardening.test.js`.
- Covered: successful and invalid requests, missing fields, invalid ObjectIds, duplicates, authentication failures, refresh rotation and reuse detection, login lockout, suspended organization refresh blocking, configured cookie expiry, authorization and permission failures, role hierarchy, organization isolation, CRUD for every module, attendance timezone handling, duplicate prevention, summary aggregation and reports, notifications, file upload/download/type rejection/deletion, task-only document project access, workflow validation/activation/manual execution/triggered execution/scheduled job/overdue trigger, numeric workflow conditions, analytics aggregations and department-manager scoping, JSON + CSV reports, CSV import (create/skip/error rows, temp cleanup), CSV export, audit/activity logs, system endpoints, background job functions.
- **Result in this workspace: 33 tests, 33 passed, 0 failed** (in-memory MongoDB, `NODE_ENV=test`, rate limiting and cron disabled).
- **MongoDB note:** the original Atlas cluster cannot be resolved from this network (SRV DNS lookup times out), so `.env` points to a persistent local MongoDB at `mongodb://127.0.0.1:27017/worksphere` (`npm run mongo:start`, data in `.mongodb-data/`). Automated tests use an in-memory MongoDB. A live HTTP smoke test (`node scripts/smoke-http.js`) ran **77 checks** against the running API and local MongoDB: health, auth/refresh rotation, organization settings, departments, users, projects, tasks/comments/status, attendance check-in/out/reports, notifications, workflows, document upload/download/delete, CSV import/export/reports, analytics, audit/activity logs, logout and organization deletion. **All 77 checks passed.** To use Atlas instead, set `MONGODB_URI` in `.env` on a network that can resolve the cluster.

## Implementation Report

1. **Completed folder structure:** all folders from the specification exist under `src/` (config, controllers, services, models, routes, middleware, validators, utils, streams, jobs, uploads, logs) plus `tests/`, `tests/integration/`, `scripts/`, `postman/`.
2. **Implemented files:** 16 models, 16 controllers, 15 services, 16 route files + index, 10 middleware, 9 validator files, 15 utility files, 4 stream files, 4 job files, config (environment, database, constants, logger, seed), `app.js`, `server.js`, seed/setup/Postman scripts, `postman/WorkSphere.postman_collection.json`, `.env.example`, `.gitignore`, `README.md`, 9 test suites + helper.
3. **Total API endpoints:** 124 (System 4, Auth 10, Organizations 7, Users 11, Departments 9, Projects 12, Tasks 13, Documents 6, Attendance 9, Notifications 7, Workflows 10, Analytics 7, Reports 6, Import 4, Export 5, Audit logs 4; project documents endpoint is listed under Projects and counts for the Documents module).
4. **Database models:** Organization, User, Department, Role, Permission, Project, Task, Comment, Document, Attendance, Notification, Workflow, WorkflowExecution, RefreshToken, AuditLog, ActivityLog.
5. **Authentication architecture:** bcryptjs hashing; short-lived JWT access tokens (15m default); opaque random refresh tokens stored as SHA-256 hashes in `RefreshToken` with TTL; rotation on every refresh; reuse of a revoked token revokes all user tokens; logout revokes token(s); password reset/change/verification tokens are hashed with expiry; login lockout; httpOnly cookies + Bearer support.
6. **RBAC architecture:** roles seeded in `Role` with permission arrays from `constants.js`; `super_admin` wildcard; permission middleware for route-level checks; service-level ownership/visibility checks for projects, tasks, departments, documents, attendance, notifications, users and audit logs; organization isolation middleware for tenant scoping.
7. **Middleware details:** see [Security & Middleware](#security--middleware).
8. **File-handling implementation:** Multer disk storage, type/size validation, move from temp to permanent storage, metadata in MongoDB, access checks, streamed download, physical file removal on delete/error.
9. **Stream implementation:** CSV read pipeline (`csv-parser` + async row Transform), CSV write Transform with escaping and backpressure, batched export generator, file download stream with pipeline and disconnect cleanup.
10. **Testing results:** 33/33 automated tests pass; live HTTP smoke test against the local MongoDB passed 77/77 checks; Postman collection generated with 124 requests. Live Atlas connectivity could not be verified from this network.
11. **Remaining issues / notes:**
    - MongoDB Atlas SRV DNS is blocked in this environment; `.env` uses a local persistent MongoDB (`npm run mongo:start`) and keeps the original Atlas URI as a comment. Switch back to Atlas on a network with access.
    - SMTP is not configured in `.env`; verification/reset emails are written to `src/logs/emails.log` instead of being sent. Set `SMTP_*` variables to send real email.
    - Rate limiting uses the default in-memory store (single instance). Use a shared store if you scale horizontally (no Redis was to be used).
    - No frontend was created, as requested.
12. **Commands to run:**
    ```bash
    npm install
    node scripts/setup-env.js   # only adds missing keys to .env
    npm run mongo:start         # starts local persistent MongoDB
    npm run seed                # seeds roles/permissions + super admin
    npm start                   # or npm run dev
    npm test                    # 33 automated tests
    node scripts/smoke-http.js  # 77 HTTP checks against a running API
    ```

