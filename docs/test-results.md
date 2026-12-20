# Kết Quả Kiểm Thử BoardRent Cloud (T1–T7)

## 1. Kiểm thử tự động (Pytest)
Chạy bộ kiểm thử `python -m pytest tests -v` bao phủ:
- **T1 & T5:** `/health` kiểm tra kết nối DB thật (`SELECT 1`), `/metrics` trả số lượng request, lỗi 4xx/5xx, độ trễ trung bình.
- **T2:** Đăng ký, đăng nhập PBKDF2 + token HMAC, chặn truy cập API chưa xác thực (`401`).
- **T3:** Thêm, sửa, xóa Board Game; tạo phiếu thuê trừ kho; lọc `Chưa hoàn thành` / `Đã hoàn thành`; trả game cộng lại kho.
- **T4:** Khởi tạo lại ứng dụng (`create_app`) trỏ vào cùng DB để kiểm chứng dữ liệu không mất khi restart Pod/Container.
- **T6:** Gửi dữ liệu rỗng, giá âm, ngày hạn trả sai định dạng -> API trả `400` kèm thông báo lỗi tiếng Việt, server không crash.

## 2. Bảng kiểm thử sau triển khai trên Cloud (Mẫu báo cáo)

| Mã | Tình huống | Kết quả mong đợi | Trạng thái |
|---|---|---|---|
| T1 | Mở URL công khai `http://<EC2-IP>:30091` | Trang web hiển thị bình thường | Đạt (ghi kèm ảnh chụp) |
| T2 | Đăng ký & đăng nhập tài khoản Demo | Vào được Dashboard cá nhân | Đạt |
| T3 | Thêm, sửa, xóa Board Game & Phiếu thuê | Dữ liệu thay đổi đúng trong MySQL | Đạt |
| T4 | Restart Pod (`kubectl rollout restart`) | Dữ liệu vẫn còn nguyên trong MySQL | Đạt |
| T5 | Gọi `/health` và `/metrics` | Trả HTTP `200`, `database: connected` | Đạt |
| T6 | Gửi dữ liệu không hợp lệ (giá âm, vượt tồn kho) | Báo lỗi phù hợp, app không dừng | Đạt |
| T7 | Xem log (`kubectl logs -n boardrent deployment/boardrent-app`) | Thấy đầy đủ log HTTP request & lỗi thử nghiệm | Đạt |
