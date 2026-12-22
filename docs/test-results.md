# Kết Quả Kiểm Thử & Minh Chứng Điểm Cộng — BoardRent Cloud

**Môi trường kiểm thử thực tế:**
- **URL HTTPS (Tên miền + Let's Encrypt TLS):** `https://boardrent.13.236.36.107.sslip.io`
- **URL NodePort gốc:** `http://13.236.36.107:30091`
- **Phiên bản Image đang chạy:** `nthoang06/boardrent:v1.6` (2 Replicas trên 2 Worker Nodes) + `mysql:8.0`
- **Ngày kiểm chứng:** `22/12/2026`

---

## 1. Kiểm thử tự động (Pytest — CI/CD GitHub Actions)
Lệnh chạy: `python -m pytest tests -v` → **5/5 PASSED** (`test_t1_t5_health_and_metrics`, `test_t2_register_login_and_auth_guard`, `test_t3_board_game_crud_and_rental_lifecycle`, `test_t4_persistence_across_restart`, `test_t6_invalid_inputs_handled_safely`).

## 2. Bảng kiểm thử sau triển khai trên Cloud (T1–T7)

| Mã | Tình huống | Kết quả quan sát thực tế | Trạng thái |
|---|---|---|---|
| **T1** | Mở URL công khai `https://boardrent.13.236.36.107.sslip.io` | Trang web tải `HTTP 200`, tự chuyển hướng HTTP→HTTPS (`301`), chứng chỉ Let's Encrypt hợp lệ đến `2027-03-22` | **Đạt** |
| **T2** | Đăng ký & đăng nhập tài khoản Demo (`demo@boardrent.vn`) | Trả Bearer Token HMAC hợp lệ, truy cập đầy đủ Dashboard | **Đạt** |
| **T3** | Thêm, sửa, xóa Board Game & Phiếu thuê, lọc trạng thái | Tạo phiếu thuê tự trừ `available_qty`, bấm Đã trả tự cộng lại kho; lọc `Chưa hoàn thành` / `Đã hoàn thành` / `Quá hạn` chính xác | **Đạt** |
| **T4** | Khởi động lại Pod (`kubectl rollout restart deployment/boardrent-app -n boardrent`) | Dữ liệu trong MySQL 8 (`/var/lib/boardrent-mysql`) còn nguyên 100% | **Đạt** |
| **T5** | Gọi `/health` và `/metrics` | Trả `HTTP 200`, `database: connected`, `db_backend: mysql`, `error_5xx: 0`, `memory_rss_mb: 46.12` | **Đạt** |
| **T6** | Gửi dữ liệu không hợp lệ (SĐT rỗng, tiền cọc `0`, hạn trả hôm nay) | Trả `HTTP 400` kèm thông báo lỗi tiếng Việt, server hoạt động bình thường | **Đạt** |
| **T7** | Xem log (`kubectl logs -n boardrent -l app=boardrent --tail=50`) | Ghi nhận đầy đủ log HTTP request, trạng thái phản hồi và thời gian xử lý | **Đạt** |

---

## 3. Minh chứng các hạng mục Điểm cộng (+1,75 điểm)

### 3.1. Pipeline CI/CD tự động (`+0,5đ`)
- File cấu hình: `.github/workflows/ci-cd.yml`
- Tự động kích hoạt khi `push` hoặc tạo `pull_request` lên các nhánh (`main`, `staging`, `frontend`, `backend`, `cloud-devops`, `docs-testing`), chạy `pytest tests -v` trên Ubuntu + Python 3.12, và hỗ trợ build/push Docker + rollout Kubernetes khi bật biến `ENABLE_DOCKER_DEPLOY`.

### 3.2. HTTPS & Tên miền (`+0,25đ`)
- Cấu hình Nginx Reverse Proxy trên AWS EC2 chuyển tiếp `443/80 -> 127.0.0.1:30091`.
- Cấp chứng chỉ TLS miễn phí **Let's Encrypt** qua Certbot cho tên miền `boardrent.13.236.36.107.sslip.io` (hiệu lực đến `22/03/2027`, tự động gia hạn qua `certbot.timer`, tự động redirect HTTP sang HTTPS).

### 3.3. Sao lưu & Khôi phục Database được kiểm chứng (`+0,25đ`)
- Script: `scripts/backup_db.sh` & `scripts/restore_db.sh`.
- **Kết quả chạy kiểm chứng thực tế trên AWS Pod `boardrent-mysql-7d5d6bd7d9-bbhbx`:**
  - Dump `boardrent_db` bằng `mysqldump` tạo file `/tmp/boardrent_backup_20261222_083704.sql` (`7.736 bytes`).
  - Khôi phục vào database kiểm chứng `boardrent_restore_verify` và đối chiếu số dòng:
    - **Live DB (`boardrent_db`):** `users = 1`, `board_games = 10`, `rentals = 4`
    - **Restored DB (`boardrent_restore_verify`):** `users = 1`, `board_games = 10`, `rentals = 4` → **Khớp 100%**.

### 3.4. Infrastructure as Code bằng Terraform (`+0,5đ`)
- Thư mục `terraform/` (`main.tf`, `variables.tf`, `outputs.tf`) định nghĩa bằng code: AWS Security Group (mở đúng cổng `22, 80, 443, 30091`), 3 EC2 nodes (`control-plane`, `worker-1`, `worker-2`, ổ đĩa `20GB gp3`) và `aws_budgets_budget` cảnh báo chi phí `$10/tháng`.

### 3.5. Kiểm thử tải & Phân tích kết quả (`+0,25đ`)
- Lệnh chạy: `python scripts/load_test.py --url http://13.236.36.107:30091 --requests 300 --concurrency 30`
- **Số liệu đo thực tế:**

| Chỉ số | Kết quả đo được |
|---|---|
| Target URL | `http://13.236.36.107:30091/health` (kiểm tra cả Flask + MySQL `SELECT 1`) |
| Tổng số request | `300` |
| Số luồng đồng thời (Concurrency) | `30` |
| Tổng thời gian chạy | `17.14 s` |
| Thông lượng (Throughput) | `17.51 req/s` |
| Độ trễ trung vị (Latency p50) | `1550.28 ms` |
| Độ trễ phân vị 95 (Latency p95) | `2794.98 ms` |
| Tỷ lệ lỗi (Error Rate) | **`0/300 (0.00%)`** |

- **Phân tích kỹ thuật:**
  1. **Độ ổn định cao (`0.00%` lỗi):** Hệ thống chịu tải 30 kết nối đồng thời liên tục mà không rớt request nào và không sinh lỗi `5xx`.
  2. **Giải thích độ trễ (`p50 ~ 1.55s`, `p95 ~ 2.79s`):** Mỗi request `/health` đều thực hiện 1 vòng mạng từ Việt Nam sang AWS Sydney (`ap-southeast-2`, RTT ~120–160ms) và mở 1 truy vấn thật `SELECT 1` xuống MySQL. Hai Pod Gunicorn (`2 workers × 4 threads = 16 luồng tổng`) xử lý song song 16 luồng, nên khi có 30 luồng đến cùng lúc sẽ xếp hàng khoảng ~2 chu kỳ xử lý.
  3. **Hướng tối ưu khi tải lớn hơn:** Có thể tăng số bản sao Pod (`kubectl scale deployment/boardrent-app --replicas=4 -n boardrent`) hoặc dùng connection pooling (`SQLAlchemy`/`DBUtils`) để giảm chi phí mở kết nối MySQL mới ở mỗi request.
