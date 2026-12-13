# Backend Delivery Checklist

Check an item after its acceptance criteria have been verified. Leave planned or partially delivered work unchecked.

## News Feed verification

- [x] Local NestJS and isolated Docker MongoDB verified cursor pagination in both directions, tied creation times, insertion and hiding between pages, filter and direction binding, invalid requests, exhaustion, and the legacy offset response. `npm run build` and `npm test` passed (12/12). [Cursor contract](../handoff/FRONTEND_INTEGRATION.md#news-feed-pagination)

## Step 0 · Record the baseline

- [x] Record backend work and frontend dependencies in a repository-specific checklist.
- [x] Complete the NestJS migration and publish the initial integration handoff. [Backend migration](../migrations/NESTJS_BACKEND.md) · [Frontend handoff](../handoff/FRONTEND_INTEGRATION.md)
- [x] Deliver role-based post access, moderation with a rejection reason, comment authorization, recipient notifications, password change and reset, and Cloudinary thumbnail cleanup. Baseline verification is recorded in the initial handoff.

## Step 1 · Update docs and prepare frontend handoff 2

- [x] Reconcile local setup, current password, moderation and media contracts, and source links with the delivered frontend. [Frontend handoff 2](../handoff/FRONTEND_INTEGRATION.md)
- [x] Publish the handoff 2 contract and index the local verification evidence for both repos. Deployed dev browser acceptance remains tracked under Step 3.

## Step 2A · Fix follow notification delivery and support the unread bell

- [x] Comment creation already writes the comment and the post author's notification within the same MongoDB transaction when the author is a different user. Both writes roll back together.
- [x] Save the follow relationship and its notification in one transaction on the follow branch. Unfollow updates the relationship without creating a notification. HTTP integration tests verified normal-user follow, unfollow, and rollback behavior. Keep the generic notification creation endpoint admin-only.
- [x] Publish recipient-scoped APIs for unread count and marking notifications as read. Verify count changes, repeated read requests, and denied cross-recipient access. PR #13. Local HTTP verification confirmed count changes, idempotent repeat reads, and cross-recipient denial.
- [x] If live tab updates are needed after the count API ships, provide an authenticated SSE signal that lets the client refetch its unread count. Verify recipient isolation and reconnect behavior. PR #14. Local HTTP verification confirmed stream authentication, recipient isolation, and delivery after reconnect.

## Step 2B · Complete moderation workflows

- [x] Define and implement author resubmission for rejected posts and moderation history. Verify ownership, role permissions, and state transitions. Publish the dev contract for the frontend. PR #15. Local NestJS and MongoDB checks verified owner resubmission (200), repeat after resubmission (409), non-owner resubmission (404), and history access for author and Manager (200), unrelated User (404), and guest (401). API contract: [frontend handoff](../handoff/FRONTEND_INTEGRATION.md#rejected-post-resubmission).
- [x] Implement pending revisions while keeping the approved public revision readable at the same URL. PR #16. MongoDB HTTP verification covered rejection, resubmission, and approval at the same public URL.
- [x] Enforce separate reviewers where applicable and record the reason for a single-reviewer exception. PR #16. MongoDB HTTP verification covered blocked self-approval, approval by another reviewer, and the recorded reason for the sole-reviewer exception.
- [x] Implement authorized emergency hide and restore with a reason and an audit trail. PR #17. MongoDB HTTP verification covered permissions, required reasons, public access, audit history, and revision approval while hidden.

### Agreed moderation rules

#### Publishing and editing posts

- New posts start in `PENDING` for users, moderators (`MANAGER`), and administrators. Moderators and administrators have equal approval permissions and can approve each other's posts.
- When at least two reviewers are regularly active, a new post requires approval from someone other than its author. An edited version requires approval from someone other than its editor.
- When only one reviewer is available, they may approve their own work and must record the reason in the moderation history.
- Changes to a published post's title, content, or thumbnail create a version for review. Readers continue to see the approved version until the revised version is approved and published.

#### Rejection, resubmission, and emergency removal

- Moderators and administrators must give a rejection reason that the author can see. After editing, the author can select **Resubmit for review** to return the revised version to `PENDING`.
- Moderators and administrators can hide a post from public view immediately and must record a reason. Any pending revision follows its own review workflow.
- The moderation history records the post version, action, actor, timestamp, and reason when applicable. It covers approvals, rejections, self-approvals, and emergency removals.

## Step 3 · Ship the signed avatar contract on dev

- [x] Implement signing and confirmation for authenticated avatar uploads. Publish endpoints, public upload fields, accepted types and size, expiration, and error codes. Return the persisted avatar URL on success and limit signing responses to public upload parameters. Keep thumbnail and editor image contracts as they are.
- [x] Verify the signed upload contract against local NestJS and an isolated MongoDB database with real Cloudinary uploads. The HTTP smoke test covered type and size validation, upload rejection, missing-asset confirmation, grant ownership, profile-only edits, expiry, and a successful retry with a fresh grant. Running the worker cleanup pass for an expired test asset produced `purged` in MongoDB and Cloudinary returned 404 for the asset. [API contract](../handoff/FRONTEND_INTEGRATION.md#signed-avatar-upload-pr6)
- [x] Local Edge E2E with isolated MongoDB and real Cloudinary verified that blocking upload or confirmation preserves the saved avatar. A retry before expiry reused the same upload after blocked confirmation. Advancing the browser clock past the grant expiry triggered a new signature and upload, and the saved avatar persisted after reload.
- [ ] Verify signed upload and confirmation from the browser against the deployed TechNews backend dev environment. Record the deployment and test results before marking this handoff complete.

## Step 4 · Deliver platform changes separately

- [x] Move TechNews routes to `/api/v1`, retire the legacy `/api` prefix, and document the compatibility policy and coordinated cutover. Local build and all 11 HTTP regression tests passed, including v1 public reads, authentication, SSE, avatar request validation, and legacy 404 responses. The paired frontend API client smoke test also passed against local NestJS and MongoDB. [Migration guide](../migrations/NESTJS_BACKEND.md#endpoint-inventory) · [PR #19](https://github.com/tlavu2004/technews-backend/pull/19)
- [x] Organize NestJS features under `src/modules/`. Keep each `*.module.ts` at the feature root and group its other files in role-specific directories, including `controllers/`, `services/`, and `models/`. Shared image handling lives in `src/modules/media/`; HTTP helpers and guards remain in `src/common/`. The refactor preserves the `/api/v1` contract, schemas, and migration tooling. Backend build and all 11 local MongoDB HTTP regression tests passed.
- [ ] Deferred beyond handoff 2. Define a graph use case and qualify Neo4j in a separate change with its own data model, contract, and tests.
