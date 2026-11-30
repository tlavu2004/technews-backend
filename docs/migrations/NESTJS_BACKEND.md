# NestJS backend migration

The backend uses NestJS, TypeScript, the Express adapter, and MongoDB with Mongoose. Controllers define the HTTP contract, services handle application logic, guards enforce access rules, and an interceptor handles Multer and Cloudinary uploads.

## Local setup

Use Node.js 22 or later and Docker with Compose. Run these commands in PowerShell from the backend repository.

```powershell
npm ci
Copy-Item .env.example .env
npm run db:up
```

Set `JWT_SECRET` in `.env` before starting the backend. Set the three `CLOUDINARY_*` variables for live uploads and `GMAIL_USER` and `GMAIL_PASS` to send password-reset codes.

```powershell
npm run dev
```

To run the compiled backend, use `npm run build` followed by `npm start`.

The default API base URL is `http://localhost:3000/api`. Compose publishes MongoDB on loopback at `MONGODB_PORT` and runs `mongod` at `MONGODB_CONTAINER_PORT` inside the container. `MONGODB_CONTAINER_HOST` selects the health check host. Compose initializes the single-node replica set using `MONGODB_REPLICA_SET` and `MONGODB_REPLICA_ADVERTISED_HOST`. Changing the replica set name or advertised address on an existing volume requires updating the stored replica set configuration. Run `npm run db:down` to stop MongoDB while retaining the `mongo-data` volume.

The API and migration CLI construct the local connection string from `MONGODB_HOST`, `MONGODB_PORT`, and `MONGODB_REPLICA_SET`, and select the database using `MONGODB_DATABASE`. If Moodly already uses `27017`, set `MONGODB_PORT=27018` in TechNews and leave `MONGODB_URI` empty. A full `MONGODB_URI` overrides the generated connection string. Older configurations can still use `MONGODB_DATABASE_NAME` and `MONGO_LOCAL_PORT`.

For sample data, run `npm run migrate:up` against a new development database before starting the backend. Use `npm run migrate:status` to check the existing changelog. The seed migration creates indexes for posts, categories, tags, and the legacy `accounts` collection. Mongoose retains the existing collection names and schema indexes, including unique indexes for `users.email` and `users.username`.

The migration CLI compiles the TypeScript files before running. It keeps the original `20241219025415-create-core-collections.js` filename in the changelog so a previously applied migration remains applied.

## Endpoint inventory

The migration preserved all 48 original HTTP methods and paths. The password lifecycle adds one endpoint. Every path below uses the `/api` prefix.

| Module | HTTP methods and paths |
| --- | --- |
| Auth · 5 | `POST /auth/signup` · `POST /auth/signin` · `POST /auth/forgot-password` · `POST /auth/reset-password` · `GET /auth/check-token` |
| Categories · 4 | `GET /categories` · `POST /categories` · `PUT /categories/:id` · `DELETE /categories/:id` |
| Comments · 4 | `GET /comments` · `POST /comments` · `PUT /comments/:id` · `DELETE /comments/:id` |
| Notifications · 2 | `POST /notifications` · `GET /notifications/:userId` |
| Posts · 18 | `GET /posts` · `POST /posts` · `DELETE /posts` · `POST /posts/search` · `POST /posts/uploads` · `GET /posts/pending` · `GET /posts/metrics` · `GET /posts/:id` · `PUT /posts/:id` · `DELETE /posts/:id` · `GET /posts/:id/comments` · `PATCH /posts/:id/view` · `PATCH /posts/:id/upvote` · `PATCH /posts/:id/downvote` · `PATCH /posts/:id/bookmark` · `PATCH /posts/:id/status` · `POST /posts/:id/approve` · `POST /posts/:id/reject` |
| Tags · 4 | `GET /tags` · `POST /tags` · `PUT /tags/:id` · `DELETE /tags/:id` |
| Users · 12 | `GET /users/statistics` · `GET /users/statistics/registrations` · `GET /users/statistics/posts` · `GET /users/manage-accounts` · `GET /users/:id` · `PUT /users/:id` · `DELETE /users/:id` · `POST /users/:id/follow` · `PATCH /users/:id/toggle-ban` · `PATCH /users/:id/toggle-role` · `POST /users/upload` · `POST /users/change-password` |

## API compatibility

- Existing handlers retain their status codes and response keys except for the changes listed here. The API retains Mongoose `_id`, the JWT `id` claim, the `Authorization: Bearer <token>` header, CORS, and authentication error responses.
- The static `GET /posts/pending` and `GET /posts/metrics` routes require MANAGER or ADMIN. Pending lists active `PENDING` posts. Metrics returns HTTP 200 with `success: true` and its existing top-level counters.
- Multipart fields are `image` for `POST /posts/uploads`, `upload` for `POST /users/upload`, and `thumbnail` for `POST /posts` and `PUT /posts/:id`. Standalone uploads return `{ success: true, url }`. A new thumbnail sent to the PUT endpoint now updates the post.
- Protected upload routes check authorization before processing multipart. Upload errors return JSON with `success` and `message`. Unsupported MIME types return 400. Other Multer and Cloudinary failures return 500.
- Post thumbnail writes track the Cloudinary public ID internally. The backend attempts to remove an unattached upload after a failed write and removes the previously owned thumbnail after a successful replacement, provided no post still references it. Existing images without ownership metadata and standalone uploads are retained. Cleanup errors are logged and require operator follow-up. Uncertain commits are also logged for follow-up.
- User JSON omits `passwordHash`. Password reset requests with a missing verification code return HTTP 400 and `Invalid verification code`. Unknown routes and malformed JSON use the NestJS error format.

## Password lifecycle API

| Endpoint | JSON body | Result |
| --- | --- | --- |
| `POST /api/users/change-password` | `{ "currentPassword": "...", "newPassword": "..." }` | Requires a bearer token. Returns 200 with `success: true` after a successful password change, 400 for invalid input or an incorrect current password, and 401 for an invalid or revoked session. |
| `POST /api/auth/forgot-password` | `{ "email": "user@example.com" }` | Returns the same 200 response for known and unknown email addresses. Eligible accounts receive a reset code by email. |
| `POST /api/auth/reset-password` | `{ "email": "user@example.com", "code": "...", "newPassword": "..." }` | Returns 200 after a successful reset. Invalid, expired, exhausted, or reused codes return 400. |

New passwords must be at least eight characters and no more than 72 UTF-8 bytes. Reset codes are stored as keyed hashes in MongoDB, expire after 10 minutes, allow five incorrect attempts, and can be used once. Requests within 60 seconds reuse the existing issuance window and send no additional email. Password updates invalidate earlier JWTs and clear pending reset codes. A revoked JWT returns 401 with `isExpired: true`. Sign in again after a password change or reset. Existing JWTs without a version remain valid for users who have not changed or reset their password.

## Verification

| Check | Result |
| --- | --- |
| Backend TypeScript build | Passed. |
| HTTP integration suite with Docker MongoDB | Covers sign-in and JWT, password change and reset limits, concurrent reset, multipart uploads, rollback, post visibility and moderation, and role checks. |
| Seed migration on a separate database | Applied and confirmed in the changelog. Seeded 6 users, 10 categories, 20 tags, 15 posts, and 3 comments. |
| Frontend Vite build and Chrome smoke test | Passed sign-in, search filtering, viewing a post, avatar upload, and blocking a USER from admin statistics. |

The HTTP suite creates and removes its own local test database. Set `MONGODB_PORT` in the shell or in `.env` if MongoDB uses a custom port. The HTTP suite and browser smoke test exercise multipart requests with a stubbed Cloudinary SDK response. PR #6 verified live Cloudinary thumbnail cleanup. The runtime upgrade reverified all three multipart fields and cleanup after a failed and a successful replacement. PR #8 verified delivery of a real Gmail reset code, password reset, and revocation of the old JWT. The HTTP suite uses stubs for external services.

## Post and account access

- Public post list, search, detail, and per-post comments expose active approved posts. A signed-in user can also read their own active posts in any status. Managers and administrators can read all active posts.
- Post updates and deletes require ownership or a moderation role. Bulk deletes roll back if any requested post cannot be deleted. Ordinary authors who edit an approved post send it back to the review queue. The update payload accepts title, content, category, tags, and thumbnail.
- Approval, rejection, and status changes require MANAGER or ADMIN. Rejection requires a non-empty `reason` and returns the updated post with `rejectionReason`. A later status change clears the reason.
- Account listing, role changes, bans, and deletion require ADMIN. Administrator accounts are protected from those mutations. Profile updates require ownership.
- Frontend clients need a bearer token when searching for drafts, pending posts, rejected posts, or personal bookmarks, and when opening a non-public post or its comments. The rejection UI needs to send `reason`. Share links continue to work for approved posts without authentication.

## Backend acceptance before frontend work

These items belong to the backend phase. The migration and smoke tests above do not close them.

- Category and tag mutations require MANAGER or ADMIN. Reads remain public. Only the author can edit a comment. The author or a moderator can delete it. Comments outside the caller’s mutation scope return 404. Only the recipient can list their notifications. The legacy manual notification endpoint requires ADMIN.
- **Media cleanup.** PR #6 verified both failed-write and replacement cleanup in development Cloudinary.
- Comment creation and deletion update the post counter and linked comment notifications in the same transaction. Deletion uses `postId` and recounts remaining comments. Notifications created before this change lack a comment link and are retained.
- **Email delivery.** PR #8 completed the development mailbox test. The runtime upgrade verified Gmail SMTP authentication with the updated mailer.
- **Runtime dependencies.** After the runtime upgrade, `npm audit --omit=dev` reported zero advisories. A clean `npm ci`, the TypeScript build, and all eight HTTP tests passed on Node.js 24 with Docker MongoDB.

## Frontend handoff

- Exercise post creation and editing, thumbnail replacement and retention, and avatar upload against the development Cloudinary account.
- Verify moderation and statistics screens with ADMIN and MANAGER accounts after the backend access rules are finalized.
- Update Edit Profile to call `POST /api/users/change-password` with a bearer token. Keep Forgot Password on the existing auth endpoints. Show the generic forgot-password response for any email and require sign-in after a successful password change or reset.
