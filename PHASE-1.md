# Bàn giao phase 1

NestJS TypeScript chạy qua Express adapter. Bảy module gồm Auth, Categories, Comments, Notifications, Posts, Tags và Users. Controller khai báo route và trả mã HTTP, service xử lý nghiệp vụ, guard kiểm tra JWT và quyền, interceptor xử lý Multer và chuyển file sang Cloudinary.

## Chạy cục bộ

Cần Node.js 22 trở lên và Docker Desktop hoặc Docker Engine có Compose. Các lệnh dưới đây dùng PowerShell tại thư mục backend.

```powershell
npm ci
Copy-Item .env.example .env
npm run db:up
```

Đặt `JWT_SECRET` trong `.env` trước khi chạy backend. Để upload thật, cấu hình ba biến `CLOUDINARY_*`. Để gửi mã đặt lại mật khẩu, cấu hình `GMAIL_USER` và `GMAIL_PASS`.

```powershell
npm run dev
```

Hoặc chạy bản build.

```powershell
npm run build
npm start
```

API mặc định ở `http://localhost:4000/api`. Docker chạy MongoDB trên loopback, với replica set một node để các transaction bài viết hoạt động. Dữ liệu nằm trong volume `mongo-data`. Nếu đổi cổng host, đặt `MONGO_LOCAL_PORT` trong `.env` và cập nhật cổng trong `MONGODB_URI`. `npm run db:down` dừng MongoDB và giữ dữ liệu trong volume.

Migration seed là tùy chọn. Chạy trên database dev mới trước khi khởi động backend nếu cần dữ liệu mẫu.

```powershell
npm run migrate:up
npm run migrate:status
```

Migration gốc và changelog được giữ lại. Migration tạo các index cho `posts`, `categories`, `tags` và collection cũ `accounts`. Mongoose giữ tên model, collection nghiệp vụ và các index unique khai báo trong schema, gồm `users.email` và `users.username`. Phase này không yêu cầu chuyển dữ liệu `accounts` sang `users`.

## Endpoint đã chuyển

Đã đối chiếu method và đường dẫn của cả 48 endpoint với router Express cũ. Mọi đường dẫn trong bảng đều có tiền tố `/api`.

| Nhóm | Method và URL |
| --- | --- |
| Auth · 5 | `POST /auth/signup` · `POST /auth/signin` · `POST /auth/forgot-password` · `POST /auth/reset-password` · `GET /auth/check-token` |
| Categories · 4 | `GET /categories` · `POST /categories` · `PUT /categories/:id` · `DELETE /categories/:id` |
| Comments · 4 | `GET /comments` · `POST /comments` · `PUT /comments/:id` · `DELETE /comments/:id` |
| Notifications · 2 | `POST /notifications` · `GET /notifications/:userId` |
| Posts · 18 | `GET /posts` · `POST /posts` · `DELETE /posts` · `POST /posts/search` · `POST /posts/uploads` · `GET /posts/pending` · `GET /posts/metrics` · `GET /posts/:id` · `PUT /posts/:id` · `DELETE /posts/:id` · `GET /posts/:id/comments` · `PATCH /posts/:id/view` · `PATCH /posts/:id/upvote` · `PATCH /posts/:id/downvote` · `PATCH /posts/:id/bookmark` · `PATCH /posts/:id/status` · `POST /posts/:id/approve` · `POST /posts/:id/reject` |
| Tags · 4 | `GET /tags` · `POST /tags` · `PUT /tags/:id` · `DELETE /tags/:id` |
| Users · 11 | `GET /users/statistics` · `GET /users/statistics/registrations` · `GET /users/statistics/posts` · `GET /users/manage-accounts` · `GET /users/:id` · `PUT /users/:id` · `DELETE /users/:id` · `POST /users/:id/follow` · `PATCH /users/:id/toggle-ban` · `PATCH /users/:id/toggle-role` · `POST /users/upload` |

## Hợp đồng API và thay đổi có chủ đích

- Giữ method, URL, mã HTTP và các trường JSON của handler cũ ngoài các thay đổi dưới đây. Giữ `_id`, JWT với claim `id` và `JWT_SECRET`, định dạng `Authorization: Bearer <token>`, CORS và mã lỗi xác thực theo API cũ.
- `GET /posts/pending` và `GET /posts/metrics` trả HTTP 200 từ handler tĩnh. Trước đây `GET /posts/:id` bắt hai URL này và trả 404. Hai route tĩnh dùng mức truy cập công khai theo khai báo cũ. Handler `pending` lọc `APPROVED`, còn `metrics` trả `success: false` cùng các bộ đếm.
- Giữ field `image` cho `POST /posts/uploads`, `upload` cho `POST /users/upload` và `thumbnail` cho `POST /posts` cùng `PUT /posts/:id`. Hai endpoint upload riêng trả `{ success: true, url }`. Khi gửi file `thumbnail` mới qua PUT, URL từ Cloudinary được lưu vào bài. Trước đây handler PUT bỏ qua file đã tải.
- Với upload cần xác thực, guard chạy trước khi đọc multipart hoặc ghi lên Cloudinary. Khi một request vừa sai quyền vừa sai file, lỗi quyền được trả trước. Lỗi Multer và Cloudinary trả JSON `{ success: false, message }` thay cho HTML của Express. MIME bị từ chối trả 400, lỗi Multer khác và lỗi lưu ảnh trả 500.
- Đã loại `passwordHash` khỏi JSON người dùng. Mật khẩu lưu trong MongoDB và đối chiếu bcrypt khi đăng nhập vẫn dùng cùng schema.
- Đặt lại mật khẩu khi thiếu mã xác minh trả HTTP 400 với `Invalid verification code`. Các lỗi ngoài handler, như URL không tồn tại hoặc JSON sai cú pháp, dùng định dạng lỗi mặc định của NestJS.

## Kết quả kiểm thử

| Kiểm tra | Kết quả |
| --- | --- |
| `npm run build` | Đạt. TypeScript biên dịch vào `dist/`. |
| `npm test` với MongoDB Docker | 4/4 bài kiểm thử Node đạt. Bao phủ đăng nhập và JWT, multipart cho cả ba field, tạo bài trong transaction, sửa ảnh, tìm kiếm, chi tiết bài, tăng lượt xem, vote và bookmark, quyền tác giả và vai trò, cùng định tuyến `pending` và `metrics`. |
| Migration trên database kiểm thử riêng | `migrate:up` và `migrate:status` đạt. Seed 6 người dùng, 10 danh mục, 20 tag, 15 bài và 3 bình luận. |
| Build bản sao frontend | Vite build đạt. |
| Chrome với frontend đã build | Đạt đăng nhập và lưu JWT/người dùng, lọc danh sách bằng ô tìm kiếm, mở chi tiết bài, upload avatar và chặn tài khoản USER ở màn thống kê admin. |

`npm test` dùng replica set cục bộ, tự tạo và dọn database riêng. Khi dùng cổng MongoDB khác mặc định, đặt `MONGO_LOCAL_PORT` trong môi trường shell trước khi chạy test. Smoke test trình duyệt cũng dùng database riêng. Cả hai bộ kiểm thử truyền multipart qua HTTP và thay hàm upload SDK bằng phản hồi giả lập. Upload vào tài khoản Cloudinary và gửi Gmail thật chưa được xác minh.

`npm audit --omit=dev` báo 19 vấn đề dependency runtime, gồm 3 critical, 12 high và 4 moderate. Đây là hạng mục cần xử lý trước khi triển khai production.

## Frontend cần xác nhận

- Kiểm tra lại luồng tạo và sửa bài từ UI với tài khoản Cloudinary dev, gồm giữ ảnh cũ và thay file thumbnail, cùng luồng chỉnh ảnh đại diện.
- Đi qua giao diện duyệt bài và thống kê bằng tài khoản ADMIN và MANAGER. Backend xác nhận quyền cho hai luồng này, smoke test trình duyệt đã kiểm tra từ chối USER.
- Trang Edit Profile hiện gọi `POST /api/users/reset-password`, một URL không có trong router cũ. Luồng Forgot Password gọi `POST /api/auth/reset-password`. Cần xác nhận yêu cầu đổi mật khẩu khi đã đăng nhập và kiểm thử gửi mã với Gmail dev.
- Nếu frontend sẽ gọi `pending` hoặc `metrics`, chốt hợp đồng trạng thái và cờ `success` trước khi phụ thuộc vào phản hồi hiện tại.

## Các mục cần chốt ở phase 2

- Chốt ma trận quyền cho route đọc `pending` và `metrics`, duyệt/từ chối/xóa bài, CRUD danh mục/tag, sửa/xóa hồ sơ và bình luận, truy cập thông báo theo `userId`. Nhiều route hiện chỉ yêu cầu đăng nhập. Quyền quản lý tài khoản của MANAGER và thống kê tổng chỉ dành cho ADMIN cần được xác nhận.
- Chốt phạm vi bài được xem ở list/search/detail, quy tắc xóa và bookmark/vote, dữ liệu trả khi duyệt/từ chối, nơi lưu lý do từ chối, và cách xử lý ảnh đã upload khi ghi database thất bại.
- Comment trỏ về bài bằng `postId`, trong khi luồng xóa cũ tìm theo `comments` và thao tác `commentsID` ngoài schema. Cần thống nhất cập nhật bộ đếm và tính nhất quán giữa bài, bình luận, notification.
- Chốt hạn dùng, giới hạn thử và lưu trữ mã reset khi chạy nhiều instance. Migration cũ còn collection `accounts` và phần rollback gọi xóa `posts` hai lần, cần rà lại trước khi dùng rollback.
