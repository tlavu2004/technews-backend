# Frontend integration handoff 2

Handoff 2 covers the `/api/v1` API, post revisions and emergency visibility, recipient notifications with SSE, signed avatar upload, and the NestJS feature layout under `src/modules/`. The historical verification below remains tied to the builds originally tested.

## Local setup

Start Docker and run `npm ci`, `npm run db:up`, and `npm run dev` in the backend repository. Configure `.env` using the migration guide. Use a seeded development database when testing multiple roles and configured development accounts for Cloudinary and Gmail.

Start the frontend with `npm ci` and `npm run dev`. The default API base is `http://localhost:3000/api/v1`. Use the frontend `.env.example` for an explicit override if needed. See the [backend setup and endpoint inventory](../migrations/NESTJS_BACKEND.md).

## News Feed pagination

- Send `POST /api/v1/posts/search?sortField=createdAt&sortType=desc&size=9&cursor=` for the first page. The empty `cursor` opts into cursor pagination. Omit `page`. Size defaults to 10 and accepts 1–50.
- Use `sortType=asc` for Oldest First. Send the existing search and filter fields as JSON. The response is `{ success: true, data, nextCursor }`. URL-encode `nextCursor` on the next request and keep the same filters and sort direction. A null cursor means the feed is exhausted.
- Cursor pages contain approved, publicly visible posts. Both `createdAt` and the `_id` tie-breaker follow the selected sort direction. This applies to guests and authenticated readers. Posts hidden or deleted between requests are excluded from later pages.
- Invalid cursors, changed filters, unsupported sorting or pagination options, and requests for review, working copies, hidden posts, or bookmarks return HTTP 400 with code `INVALID_FEED_CURSOR`. Omitting `cursor` preserves the existing offset API and response.

## Integration checklist

| Area | Frontend work | Acceptance check |
| --- | --- | --- |
| Session handling | Send `Authorization: Bearer <token>` on protected requests and on optional-auth requests that need access to drafts or personal data. On a protected 401 with `isExpired: true`, clear the saved token and user and prompt for sign-in. | Confirm that signed-out users can browse approved posts and that a revoked token no longer works after a password update. |
| Edit Profile | Use `POST /api/v1/users/change-password` for an authenticated password change. Send the bearer token and JSON with `currentPassword` and `newPassword`. | A wrong current password returns 400. A successful change returns 200 and requires signing in with the new password. |
| Forgot Password | Use `POST /api/v1/auth/forgot-password` with `email`, then `POST /api/v1/auth/reset-password` with `email`, `code`, and `newPassword`. Show the generic request success message. Codes expire in 10 minutes, allow five wrong attempts, and have a 60-second resend cooldown. New passwords must contain at least eight characters and at most 72 UTF-8 bytes. | Verify delivery to a controlled mailbox, reset with the code, and sign in again. Invalid, expired, exhausted, and reused codes return 400. |
| Post search and detail | Attach the bearer token in the search hook for My Posts, bookmarks, and moderation. Send it on detail and comment-list requests when opening an unpublished post. Bookmark search uses the signed-in user's ID. | Guests see only approved posts. The author can open their own pending or rejected post. Other Users receive 404 for those posts. |
| Moderation and administration | Use Manager or Administrator sessions for the pending queue, metrics, moderation, and category/tag writes. Send a non-empty `reason` with rejection, including when using `PATCH /api/v1/posts/:id/status`. Account management and aggregate user statistics require Administrator. | Verify pending search, approval, and rejection with a reason. Verify that a Manager cannot manage accounts and a User cannot access moderation endpoints. |
| Comments and notifications | Show edit to the comment author and delete to the author or a moderator. Read notifications using the signed-in recipient's ID. Comments generate notifications on the server. | Use two accounts to create a comment on an approved post. Check the post count and recipient notification, then delete the comment and verify both update. Cross-recipient reads return 403. Inaccessible comment changes return 404. |
| Post and avatar images | Send multipart `thumbnail` on post create and when replacing the thumbnail. Preserve the old thumbnail when the user makes a text-only edit. The editor uploads inline images as `image` to `/api/v1/posts/uploads`, which returns `{ success, url }`. Edit Profile uses the signed avatar contract below. | Create and edit a post, keep and replace its thumbnail, and update an avatar using Cloudinary dev. Verify that failed writes preserve the previous thumbnail. |

Frontend entry points include [EditProfile.tsx](https://github.com/tlavu2004/technews-frontend/blob/main/src/components/pages/EditProfile.tsx), [useFetchPosts.ts](https://github.com/tlavu2004/technews-frontend/blob/main/src/components/hook/useFetchPosts.ts), [Post.tsx](https://github.com/tlavu2004/technews-frontend/blob/main/src/components/pages/Post.tsx) and the [post API client](https://github.com/tlavu2004/technews-frontend/blob/main/src/components/api/post.ts).

### Notification badge

- Authenticated GET `/api/v1/notifications/unread-count` returns `{ "success": true, "data": { "count": 2 } }` for the current user.
- Authenticated PATCH `/api/v1/notifications/:id/read` marks the recipient's notification as read. Repeating the request is safe. Invalid IDs return 400. Missing notifications and notifications owned by another user return 404.
- The frontend refreshes the count after marking a notification read, on navigation and on window focus. The inbox continues to use the list endpoint.

## Follow notifications

An authenticated `POST /api/v1/users/:id/follow` still toggles the relationship and returns `{ success, message }`. A successful follow adds an unread `FOLLOW` notification for the followed user in the same MongoDB transaction as the relationship. Unfollow keeps the previous notification and creates no new one. A failed notification write returns 500 and rolls back both relationship updates. Self-follow returns 400. The recipient reads their own notifications through `GET /api/v1/notifications/:userId`. The generic `POST /api/v1/notifications` remains admin-only.

The local HTTP integration suite passed all 9 tests against Docker MongoDB, including a forced notification-write failure. Paired frontend Edge E2E verified follow, unfollow, and the recipient badge after refresh using two regular accounts.

## Historical backend verification

| Check | Result |
| --- | --- |
| Clean install, TypeScript build, and HTTP regression | Passed on `main` with Node.js 24 and Docker MongoDB. All 8 HTTP tests passed. |
| Bruno API regression | All 78 requests and 78 tests passed on `main` with an isolated seeded MongoDB database and development Cloudinary. |
| Runtime audit | `npm audit --omit=dev` reported 0 vulnerabilities on the merged lockfile. |
| Cloudinary development upload | PR #6 verified thumbnail replacement and failed-write cleanup. PR #9 reverified all three multipart fields and cleanup after the SDK upgrade. |
| Gmail reset | PR #8 verified mailbox delivery, password reset, old JWT revocation, and sign-in with the new password. PR #9 reverified SMTP authentication after the mailer upgrade. |

## Handoff 2 verification

| Scope | Evidence |
| --- | --- |
| Notifications and moderation | Local HTTP and browser evidence for follow, unread counts, SSE, resubmission, published revisions and emergency visibility is indexed in the [backend checklist](../checklists/BACKEND_CHECKLIST.md) and the [frontend checklist](https://github.com/tlavu2004/technews-frontend/blob/main/docs/checklists/FRONTEND_CHECKLIST.md). |
| API v1 and NestJS layout | Backend build and 11/11 HTTP regression tests passed on local MongoDB. The paired frontend API client smoke covered sign-in, roles, post revision visibility, follow, SSE and mark-as-read. Article uploads used a mocked provider, and avatar confirmation used real Cloudinary. [API v1](https://github.com/tlavu2004/technews-backend/pull/19) · [NestJS layout](https://github.com/tlavu2004/technews-backend/pull/20) · [FE smoke](https://github.com/tlavu2004/technews-frontend/pull/15) |
| Avatar recovery | Local HTTP checks with real Cloudinary verified rejected uploads, failed confirmation, preserved avatar, and success with a fresh grant after expiry. Local browser review covered avatar replacement and profile-only edits. Local Edge E2E with isolated MongoDB and real Cloudinary verified that blocking upload or confirmation preserves the saved avatar. A retry before expiry reused the same upload after blocked confirmation. Advancing the browser clock past the grant expiry triggered a new signature and upload, and the saved avatar persisted after reload. Browser E2E on deployed TechNews dev remains open. |

Neo4j is deferred beyond this handoff.

## Live notification badge

Authenticated GET /api/v1/notifications/stream uses the bearer token and sends notifications-changed events with an empty JSON object. The server derives the recipient from the session. Refresh the unread count on each signal, including the initial event after a reconnect. Heartbeats arrive every 20 seconds, and connections end after two minutes so the client reauthenticates on reconnect. Keep focus refresh as a fallback. Signal delivery is local to a backend process. Multi-instance deployments need a shared event channel.

## Rejected post resubmission

- Authenticated POST `/api/v1/posts/:id/resubmit` accepts no body and returns `{ "success": true, "data": { "_id": "...", "status": "PENDING", "reviewRound": 2 } }` (post fields abbreviated). Only the author can resubmit. A missing, deleted or unrelated post returns 404. An owned post outside REJECTED returns 409. Editing a rejected post alone keeps it rejected.
- Authenticated GET `/api/v1/posts/:id/moderation-history` is available to the author, Manager and Administrator. Other users receive 404, and unauthenticated requests receive 401. History is excluded from public post responses.
- The history response contains chronological entries: `{ "action": "REJECTED", "actorId": "...", "actorUsername": "reviewer", "at": "2026-12-05T10:00:00.000Z", "round": 1, "reason": "Add sources" }`. Existing posts have no pre-release entries. Approval, rejection, return to review and resubmission append an entry in the same write as the state change.
- Round 1 is the initial submission. An author resubmission starts the next review round. Rounds identify review attempts and do not store snapshots of article content.

## Published post revisions

- GET /api/v1/posts/:id continues to return the published version at the same URL. Search, comments, voting and bookmarks continue to use the published post ID.
- Authenticated GET /api/v1/posts/:id/working-copy returns the working copy for the author, Manager or Administrator. Unrelated users receive 404. It uses the normal post response fields and includes revisionId when returning a separate revision.
- PUT /api/v1/posts/:id still uses multipart. An edit to a published post writes a private revision. Pass editRevisionId from the working copy (an empty string when there is no revision) to detect a stale form. Unchanged post saves do not create a revision.
- POST /api/v1/posts/search accepts reviewMode for the reviewer queue and workingCopies for the signed-in user's own posts (authorId must match). These views filter by working copy status and show the revision when present.
- Send revisionId with approve/reject and when an author resubmits a rejected revision. Stale revision IDs return 409. Rejecting a revision keeps the current version published. Approving atomically promotes the revision. The source post ID and original publication date stay the same.
- The review response includes approvalEligibility: ALLOWED, OTHER_REVIEWER_REQUIRED, or REASON_REQUIRED. For an initial submission, the author cannot approve their own work when another reviewer is available. For a revision, the same rule applies to its editor. Availability is defined as another non-banned Manager or Administrator account. The sole reviewer can self-approve with a non-empty reason. History records SELF_APPROVED with the reason and records revisionId for revision decisions.

## Emergency post visibility

- Manager and Administrator can PATCH /api/v1/posts/:id/emergency-visibility with { "hidden": true, "reason": "Remove exposed personal data" }. Use hidden: false to restore. Both actions require a reason of 1 to 1000 characters after trimming.
- Success returns HTTP 200 with the working copy and data.isHidden. Guests receive 401, ordinary users receive 403, missing/deleted posts return 404, and unpublished posts or repeated actions return 409. Invalid input returns 400.
- While hidden, direct public access, search, bookmarks, public comment reads, new comments, views and votes exclude the post. The author and reviewers can still see it in their management views and read moderation history. Restore makes the approved version available at the same URL.
- Hide and restore append EMERGENCY_HIDDEN or EMERGENCY_RESTORED with actor, time, review round and reason in the same write. A revision continues through its own review workflow. Approving a revision of a hidden post keeps the post hidden until a reviewer restores it.
- The reviewer search supports reviewMode: true and hiddenOnly: true to find hidden posts regardless of the current working copy status.

## Signed avatar upload (PR6)

1. Send authenticated POST /api/v1/users/avatar/upload-signature with { "contentType": "image/png", "sizeBytes": 12345 }. Supported types are JPEG, PNG and WebP, from 1 byte through 5 MiB.
2. The response is { success, data: { publicId, expiresAt, uploadUrl, fields } }. POST multipart to uploadUrl with file and every field exactly as issued: timestamp, public_id, asset_folder, allowed_formats, overwrite, api_key and signature. Send no TechNews bearer token to Cloudinary. Use the returned Cloudinary version for confirmation.
3. PUT /api/v1/users/:id with the normal profile fields and avatarUpload: { publicId, version }. Omit profile.avatar on this path. TechNews checks the grant owner and expiry, looks up the uploaded image and validates the version, actual format and size. It saves the avatar and optional profile changes atomically, then returns the user with the persisted profile.avatar URL. Text-only edits omit both avatar fields.
4. Signatures can be confirmed for 10 minutes in TechNews. Request a fresh signature after expiry. On a temporary verification failure, retry confirmation with the same publicId and version while valid. An upload owned by another user returns the same response as an expired session.
5. Errors include 400 AVATAR_TYPE, AVATAR_SIZE, AVATAR_INPUT or AVATAR_ASSET_INVALID; 409 AVATAR_UPLOAD_EXPIRED or AVATAR_NOT_UPLOADED; 502 AVATAR_VERIFY_FAILED; and 503 AVATAR_UNAVAILABLE. Ordinary profile validation errors still use the existing API envelope.

The old avatar endpoint remains available during rollout. Thumbnail and editor image contracts are unchanged. Cloudinary may accept the underlying signature beyond the 10-minute confirmation window. A background task cleans up unclaimed images after 65 minutes and schedules retries for failed deletions. A replaced avatar remains available in the library. Moving it to Trash applies the retention policy, and permanent deletion queues it for the worker. The backend must run with the existing Cloudinary credential configuration. Deployed TechNews dev browser acceptance is tracked separately from the local results above.

### Cloudinary folder layout

Set CLOUDINARY_MEDIA_ROOT to technews/dev on dev and technews/prod on production. Local development defaults to technews/local; production requires an explicit value. The Cloudinary product environment uses dynamic folders. Each upload supplies both asset_folder for Media Library placement and a public ID under that folder.

- Avatar (including legacy upload): technews/local/users/{userId}/avatar/{uuid}
- Post thumbnail: technews/local/posts/thumbnails/{uuid}
- Inline editor image: technews/local/posts/inline/{uuid}

New uploads use these locations. Existing stored URLs and upload routes are unchanged.

### Media library and retention

- GET /api/v1/users/avatar/library lists signed avatars for the current account. PATCH the same endpoint with action use, default, delete, restore, or purge. Every action except default takes id from the library response. Swap away from the current avatar before deleting it.
- Deleting an avatar sets a recoverable deadline. Purge requests enter the worker queue immediately. An item remains in Trash while queued or being deleted and disappears from the list after Cloudinary confirms.
- Admin-only GET and PATCH /api/v1/users/media/settings expose retentionDays (1–365, default 30) and the change history. Existing deadlines are preserved when the setting changes.
- Admin-only `DELETE /api/v1/users/media/settings/history` permanently removes all older history entries and keeps the latest at the time of the update. With zero or one entry it makes no change. It returns the same settings payload as GET and leaves the current retention value and media deadlines unchanged.
- New thumbnail and inline uploads enter a 24-hour pending window. Post saves reconcile the public and revision references in the same MongoDB transaction. Promotion and post deletion release references. The last released reference starts retention. Assets created before this change are not automatically imported into the new registry.
- Maintain a running backend process to handle the five-minute cleanup cycle. The worker leases each due asset and retries unsuccessful provider deletes. A pending avatar grant expires for confirmation after 10 minutes and remains ineligible for cleanup until 65 minutes after issuance.

## Taxonomy discovery

- Public `GET /api/v1/tags` and `GET /api/v1/categories` retain the `{ success, data }` envelope. Each active item includes `publicPostCount`, counting approved, visible, non-deleted posts once per item. Tags created through a post first appear when they have public usage. Legacy tags and tags created by a manager retain their active catalogue entry at zero posts.
- `GET /api/v1/tags/manage` and `GET /api/v1/categories/manage` require Manager or Admin and include both active and disabled records. Use `PUT /:id` with `{ "isActive": false }` or `true` to change availability. Deleting a referenced item returns 409 even if its references are in revisions. An unavailable item cannot be newly assigned, while a reference already on the working copy can remain.
- Create and update accept a JSON array of tag names in JSON or a JSON-encoded array in multipart. Omission retains tags on update. An empty array clears the list. Normalization uses NFC, case-insensitive identity and collapsed whitespace. New names use 2–40 Unicode code points and posts can select up to ten distinct tags. Invalid input returns 400 and a taxonomy availability or write conflict returns 409.
- Run the normalized tag-key migration before serving writes with this version. It keeps legacy IDs and slugs. The migration stops before writing if legacy names collide and reports the IDs for review. Resolve these references in posts and revisions before retrying with taxonomy writes paused.
- The public article listing reuses anonymous `POST /api/v1/posts/search` with fixed taxonomy IDs. Multiple values in a group use OR, and tag and category groups combine with AND.
