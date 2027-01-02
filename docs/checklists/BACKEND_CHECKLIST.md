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

## Step 5 · Backlog sau MVP

Mốc bàn giao local là BE #21 và FE #16. Nghiệm thu signed avatar trên dev đã triển khai vẫn theo Step 3.

### News Feed · [BE #22](https://github.com/tlavu2004/technews-backend/pull/22) và [FE #17](https://github.com/tlavu2004/technews-frontend/pull/17)

- [x] Công bố và kiểm tra cursor hai chiều cho feed công khai, khóa cursor theo bộ lọc và thứ tự, giữ hợp đồng offset và dùng ID để phân xử khi các bài có cùng lượt xem.
- [x] Build và 12/12 kiểm thử HTTP qua với MongoDB local, gồm dữ liệu cùng thời điểm tạo, thay đổi bài giữa các trang và cursor sai bộ lọc hoặc hướng.
- [ ] Nghiệm thu News Feed trên môi trường dev đã triển khai.

### Lộ trình PR theo thứ tự

1. Review Posts và metadata · Đã hoàn tất BE #24 và FE #19.
2. Comment workflows.
3. Moderation notifications.
4. Notification deletion and retention.
5. Pagination for moderation and media histories.
6. Tạm hoãn GraphQL và DataLoader. Xem backlog kỹ thuật để biết điều kiện đánh giá lại.
7. Elasticsearch phục vụ tìm kiếm bài viết theo từ khóa.
8. Ưu tiên Community editing (8.1), sau đó Personalized recommendations (8.2) và Vote reputation (8.3).


### Sau cặp PR đầu tiên

- [x] Review Posts. Manager/Admin gửi reviewVersion từ working-copy cho bài gốc hoặc revisionId cho bản sửa. Chỉ duyệt và từ chối bản PENDING, trả 409 khi bản thay đổi. Giữ publishedAt từ lần duyệt đầu, giữ quy tắc tự duyệt và lý do từ chối.

### [FE #20](https://github.com/tlavu2004/technews-frontend/pull/20) · Theme, CKEditor và form bài viết

`[x]` đã kiểm tra local · `[~]` còn xử lý trong FE #20 · `[ ]` để PR sau. Trạng thái phản ánh kết quả kiểm thử, không biểu thị đã merge. PR này chỉ sửa FE, giữ nguyên API BE.

#### Đã nghiệm thu local · Mục 1–19

- [x] System, Light và Dark. Giữ lựa chọn enabled/disabled cũ và theo thay đổi của hệ điều hành khi chọn System.
- [x] CKEditor và form. Kiểm tra toolbar, Source, tương phản tiêu đề, giới hạn 250 ký tự và nhập tiếng Việt.
- [x] Preview khi tạo/sửa và trước khi Restore. F5 trong cùng tab giữ nội dung và thumbnail qua sessionStorage và IndexedDB. Discard hoặc lưu thành công dọn bản nháp.
- [x] Thumbnail JPEG/PNG. Hiện dung lượng và độ phân giải, kiểm tra 10 MiB và 25 MP tại FE, tránh dùng lại URL blob đã thu hồi.
- [x] Phân biệt upload ảnh trong editor với gửi multipart kèm thumbnail. Khóa gửi lặp khi chờ, giữ dữ liệu và cho thử lại khi lỗi mạng. Tạo bài thành công trả 201.
- [x] Mục 18–19. Đối chiếu Editor, Preview và bài sau duyệt. Kiểm tra heading, định dạng chữ, danh sách, trích dẫn, ảnh và caption, bảng, nhãn ngôn ngữ code, highlight và liên kết. Đã xem Light/Dark và mẫu mobile 374px.

#### FE #20 · Đã triển khai và kiểm thử local, chờ review

Edge với form React và API, popup, vùng nhập CKEditor giả lập đã kiểm tra nháp IndexedDB, gợi ý tag, tiến độ, retry và khóa gửi. Dùng CSS bản build với HTML mẫu CKEditor ở 375×704, 1119×704, 1440×900 và 740×380 để đo kích thước và màu caret. Cần xem lại trên CKEditor Cloud và API thật khi review, đặc biệt thao tác đặt caret bằng chuột và phím mũi tên.

- [x] Căn khung Post content với các trường khác khi thay đổi chiều rộng hoặc mở DevTools.
- [x] Cho CKEditor tự tăng chiều cao đến giới hạn theo viewport rồi cuộn bên trong, giữ toolbar dễ truy cập.
- [x] Điều chỉnh vùng đệm và màu caret ở đầu, giữa, cuối và ngoài highlight vàng trong cả hai theme.
- [x] Thay datalist bằng bộ chọn Tags hỗ trợ tìm kiếm và tạo mới trên form tạo/sửa. Kiểm tra gợi ý, chọn, thêm và xóa tag.
- [x] Post completion 4/4. Đánh dấu * cho thumbnail, tiêu đề, nội dung và danh mục. Khi sửa, tính cả ảnh và danh mục hiện có. Tags tùy chọn. Cho phép đi tới trường thiếu, chặn gửi thiếu dữ liệu nhưng vẫn cho preview và lưu nháp.
- [x] Khi lưu thành công, tắt tiến trình upload và Saving… trước popup. Giữ khóa gửi đến khi đóng popup, mở khóa khi thất bại.
- [x] Refactor giới hạn trong các file draft mới, đặc biệt `draftThumbnail.ts`. Kiểm tra lại lưu, thay ảnh, Restore, Discard và dọn ảnh sau khi gửi.

#### Để PR sau

- [ ] Chuẩn hóa tên file FE theo loại component, hook và utility. Tách refactor diện rộng khỏi phần draft của FE #20.
- [ ] Thêm thao tác hiện/ẩn mật khẩu trên các form xác thực.
- [ ] Làm lại logo và đồng bộ tên tab, favicon trong PR nhận diện.
- [ ] Improve comment workflows theo phạm vi Bình luận bên dưới, dùng nhánh `feat/comment-workflows` cho FE và BE.
- [ ] Chốt phạm vi i18n, ngôn ngữ mặc định và cách dịch thông báo từ API.
- [ ] Chuẩn hóa route FE cho tạo, sửa và đọc bài. Giữ chuyển hướng từ đường dẫn cũ. `/create` là route FE, API tạo bài vẫn là `POST /api/v1/posts`.
- [ ] Cải thiện bố cục và thao tác trên thẻ bài viết.
- [ ] Giữ draft sau khi đóng tab. Chốt thời hạn, cách ly tài khoản, logout và xung đột nhiều tab trước khi chuyển metadata sang IndexedDB.
- [ ] Đồng bộ popup thành công của Approve/Reject với luồng gửi bài, giữ xử lý lỗi revision cũ.
- [ ] BE rà lại giới hạn multipart hiện tại 5 GiB cho ảnh bài viết, đối chiếu giới hạn Cloudinary và trả lỗi upload cụ thể. Giữ riêng chính sách avatar.

### Backlog còn lại

- [ ] Bình luận. Kiểm tra đọc, tạo, sửa và xóa theo vai trò và trạng thái bài. Luồng tạo hiện kiểm tra bài công khai và ghi số đếm, bình luận, thông báo trong transaction. Luồng sửa/xóa lọc theo quyền trên bình luận. Chốt quyền sửa/xóa khi bài bị ẩn, ghi lỗi tái hiện nếu có và kiểm tra đồng bộ số đếm, inbox, badge.
- [ ] Thông báo kiểm duyệt. Chốt người nhận, lý do được hiển thị và đích đến cho duyệt, từ chối và ẩn trước khi thêm sự kiện. Kiểm tra từng chuyển trạng thái và quyền xem đích đến.
- [ ] Xóa thông báo. Inbox hiện đọc theo người nhận, có API đánh dấu đã đọc và đếm chưa đọc. Chốt xóa từng mục, hàng loạt hoặc retention, khi nào xóa cứng và tác động lên badge. Kiểm tra cách ly người nhận và số chưa đọc.
- [ ] Danh sách dài. Đo kích thước moderation history, avatar library và lịch sử Media settings trước khi chốt endpoint nào cần phân trang. Kiểm tra qua nhiều trang và sau thao tác thay đổi dữ liệu.
- [ ] Elasticsearch. Chốt tập dữ liệu và cơ chế đồng bộ khi duyệt, thay revision, ẩn, xóa. Kiểm tra tìm mờ, đồng nghĩa, highlight và bộ lọc với dữ liệu kiểm thử, kể cả bài bị loại khỏi chỉ mục công khai.

#### 8.1 Community editing

- [ ] Tận dụng luồng revision và `editRevisionId`. Gắn mỗi đề xuất với phiên bản công khai mà người đề xuất đã đọc. Chốt quyền gửi, xem khác biệt và duyệt đề xuất.
- [ ] Tạo hai đề xuất từ cùng một phiên bản. Khi duyệt, kiểm tra phiên bản gốc và cập nhật bài trong cùng thao tác nguyên tử. Sau khi duyệt đề xuất đầu, lần duyệt thứ hai phải báo xung đột và giữ nguyên bài đã duyệt. Cho người đề xuất xem khác biệt với bản công khai mới nhất và gửi lại trên bản đó.

#### 8.2 Personalized recommendations

- [ ] Dùng MongoDB và REST để gợi ý bài công khai theo tác giả đang follow, tag quan tâm và độ mới. Dùng feed theo thời gian làm mốc đối chiếu và trả về feed này khi người đọc chưa đủ tín hiệu. Kiểm tra quyền hiển thị ở cả hai luồng.
- [ ] Chỉ đánh giá Neo4j khi có truy vấn nhiều bước cụ thể và benchmark so sánh với MongoDB trên cùng dữ liệu. Gợi ý cá nhân hóa dựa trên người đọc. “Bài viết liên quan” ở trang chi tiết dựa trên bài đang xem.

#### 8.3 Vote reputation

- [ ] Vote hiện cập nhật tài liệu Post. Chốt mức cộng và hoàn điểm tác giả khi vote, đổi vote hoặc bỏ vote. Cập nhật phiếu và điểm trong cùng transaction. Thử các request đồng thời và gây lỗi giữa hai lần ghi để xác minh rollback giữ điểm khớp với phiếu.

#### Mở rộng

MailBoard đã có tóm tắt bằng LLM và tìm kiếm ngữ nghĩa bằng embedding. TechNews ưu tiên xử lý xung đột phiên bản, cá nhân hóa và giữ dữ liệu nhất quán trước khi mở rộng AI Publishing.

- [ ] AI Publishing. Ưu tiên TL;DR chạy nền cho đúng phiên bản đã duyệt. Kiểm tra lại phiên bản trước khi ghi và bỏ kết quả cũ nếu bài đã đổi phiên bản hoặc không còn công khai.
- [ ] Gợi ý tiêu đề và tag khi tác giả chủ động yêu cầu. Chỉ áp dụng phần tác giả xác nhận.
- [ ] Bài viết liên quan. Bắt đầu bằng tag và chuyên mục của bài đang xem. Chỉ thử embedding khi có bộ dữ liệu đối chiếu với cách xếp hạng này.
- [ ] Chia sẻ link. Chốt URL công khai và quyền truy cập bài khi mở link.

#### Backlog kỹ thuật

- [ ] GraphQL và DataLoader. Đo số request, kích thước phản hồi hoặc số truy vấn MongoDB của REST dùng Mongoose populate trên Feed, chi tiết bài và bình luận. Chỉ đánh giá lại khi xác định được vấn đề cụ thể. So sánh trên cùng dữ liệu, giữ tương đương quyền, lọc và phân trang.

#### Chờ chốt nghiệp vụ



- [ ] Concurrent redemption. Chốt quy tắc đổi thưởng và bất biến cần giữ trước khi chọn cơ chế kiểm soát ghi. Kiểm tra nhiều yêu cầu đồng thời.
- [ ] Idempotent crawler workers. Chốt khóa định danh bài và cách phân công worker. Kiểm tra chống trùng khi retry, nhiều worker cùng xử lý và tiếp quản khi worker dừng giữa chừng.

### Quy trình cho từng đợt triển khai

1. Chốt phạm vi và các quyết định nghiệp vụ trước khi sửa code. Kiểm tra working tree, cập nhật `main` bằng fast-forward rồi tạo nhánh từ `main` mới nhất với tiền tố `feat/`, `fix/`, `refactor/` hoặc `docs/`. Dùng cùng tên nhánh nếu đợt có hai repo.
2. Triển khai BE trước nếu FE phụ thuộc hợp đồng mới. Ghi endpoint, payload, quyền, mã lỗi và hành vi. FE dùng API base URL tập trung. Giữ `.env` thật ngoài Git và secret ở BE. Giữ `*.module.ts` tại gốc feature BE và nhóm file theo vai trò. Tái sử dụng code hiện có và chia commit theo nội dung dễ review.
3. Chạy `npm run build` và `npm test` ở BE, `npm run typecheck`, `npm run lint` và `npm run build` ở FE. Smoke test luồng ảnh hưởng và kiểm tra thay đổi UI trên trình duyệt. Ghi môi trường, dữ liệu thử, dịch vụ thật hoặc giả lập. Chỉ tick mục đã xác minh.
4. Commit theo Conventional Commits, ký GPG và xác minh chữ ký trước khi push. Mở PR ở trạng thái Ready for review vào `main` với phần tóm tắt bằng tiếng Anh, liên kết hai PR nếu có. Gửi link, phần cần review, cách test thủ công, kết quả xác minh và phần còn mở.
5. Chờ xác nhận merge và kiểm tra HEAD trùng commit đã review. Merge BE trước nếu FE phụ thuộc BE. Dùng merge commit để giữ commit đã ký. Sau merge, về `main`, pull fast-forward, xác nhận commit PR đã vào `main`, xóa đúng nhánh đã merge ở local và remote, chạy `git fetch --prune origin`, kiểm tra working tree sạch và `main` đồng bộ. Chờ chốt ưu tiên tiếp theo.

### 4.1 Taxonomy discovery

- [x] Validate taxonomy writes and post assignments, preserve legacy references, and migrate normalized tag keys.
- [x] Expose public taxonomy popularity, protect management reads and writes, and reject deletion while referenced.

Verified with the Phase 1 HTTP suite on an isolated MongoDB replica-set database. Coverage includes multipart tag names, Unicode collisions, concurrent assignment, disabled references, catalogue permissions, public counts, and migration preflight.
