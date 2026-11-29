# Test API TechNews bằng Bruno

Collection bao phủ 48 endpoint dưới `/api`. Thư mục `Suite` chạy theo thứ tự, từ đăng ký tài khoản test đến dọn dữ liệu có endpoint xóa. Các request truyền token và ID qua biến runtime của Bruno.

## Chạy bộ test

1. Chạy backend với MongoDB replica set đã seed và cấu hình Cloudinary. Mặc định environment `Local` dùng `http://127.0.0.1:3000/api`. Sửa `baseUrl` nếu backend chạy ở cổng khác.
2. Thêm ba biến dưới đây vào `bruno/.env` hoặc môi trường của tiến trình Bruno. `bruno/.env` được Git bỏ qua.

   | Biến | Tài khoản seed |
   | --- | --- |
   | `BRUNO_ADMIN_PASSWORD` | `admin00@technews.com` |
   | `BRUNO_MANAGER_PASSWORD` | `manager00@technews.com` |
   | `BRUNO_USER_PASSWORD` | `user00@technews.com` |

3. Trong Bruno, mở thư mục `bruno`, chọn `Local`, rồi chạy riêng thư mục `Suite` theo thứ tự. Có thể chạy bằng CLI từ thư mục gốc của repo.

   ```powershell
   Set-Location bruno
   npx.cmd --yes --package=@usebruno/cli@4.4.0 -- bru run Suite --env Local --bail
   ```

Bộ test đăng nhập bằng ba tài khoản seed và follow rồi unfollow `user00` từ tài khoản test mới. Các thao tác ban, đổi vai trò và xóa tài khoản dùng tài khoản tạo riêng theo từng lượt chạy. Dùng database và Cloudinary dành cho dev/test. Nếu dừng giữa chừng, dữ liệu test có thể còn lại. Thông báo và ảnh upload trực tiếp có thể còn sau lượt chạy hoàn tất vì API hiện thiếu endpoint xóa tương ứng.

## Review phân quyền (#5)

Chạy `Suite` trên backend đã có thay đổi của PR #5. Manager tạo, sửa và xóa danh mục/tag. Administrator tạo thông báo thủ công, còn người nhận đọc thông báo bằng token của chính mình. Các request 75–78 phải trả 403 cho User ghi danh mục/tag hoặc tạo thông báo, và cho Administrator đọc thông báo của người khác.

## Review dọn ảnh (#6)

Chạy backend đã có thay đổi của PR #6 với Cloudinary dev. Trong Bruno, dùng environment cục bộ. Điền `thumbnailReviewToken` từ đăng nhập bằng tài khoản User dev và `thumbnailCategoryId` từ `GET /api/categories`. Giữ token thật trong cấu hình local.

Mở thư mục `Thumbnail Cleanup` và gửi lần lượt năm request. Request 01 tạo bài tạm với ảnh A. Sau request 02, kiểm tra ảnh B không còn trong Media Library. Request 03 xác nhận bài vẫn dùng ảnh A. Sau request 04, kiểm tra ảnh A đã được dọn nếu chỉ bài này sử dụng và ảnh C mở được. Request 05 đọc lại URL ảnh C từ database.

Các assertion Bruno kiểm tra HTTP và URL lưu trên bài. Kiểm tra việc xóa tài nguyên trực tiếp trong Cloudinary Media Library. Sau khi ghi nhận kết quả, dọn bài tạm và ảnh C trên môi trường dev.

## Đặt lại mật khẩu qua email

`Suite` kiểm tra email không tồn tại và mã xác nhận sai. Để kiểm tra luồng thành công, dùng tài khoản riêng và hộp thư test do bạn kiểm soát, với cấu hình gửi email của backend đã hoạt động.

1. Đặt `BRUNO_RESET_EMAIL` rồi chạy request đầu tiên trong thư mục `Mail`.
2. Lấy mã từ hộp thư, đặt `BRUNO_RESET_CODE` và `BRUNO_RESET_NEW_PASSWORD`, rồi chạy request thứ hai trên cùng tiến trình backend. Request này đổi mật khẩu của tài khoản test.
