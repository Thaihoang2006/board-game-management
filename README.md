# 🎲 BoardRent Cloud — Quản Lý Kho & Cho Thuê Board Game trên AWS Kubernetes

Ứng dụng web thuộc nhóm đề tài **Quản lý sản phẩm** (sản phẩm cho thuê là các bộ Board Game), được thiết kế chuẩn triển khai Cloud Computing với **Docker**, **MySQL 8 bền vững**, **Kubernetes 3 Node trên AWS EC2**, **Terraform IaC**, **GitHub Actions CI/CD**, **Backup/Restore DB** và **Load Testing**.

---

## 1. Mô tả Project & Thành viên nhóm
- **Tên dự án:** BoardRent Cloud (`board-game-management`)
- **URL triển khai trực tiếp (HTTPS + Tên miền):** `https://boardrent.13.236.36.107.sslip.io` *(NodePort gốc: `http://13.236.36.107:30091`)*
- **Mục tiêu nghiệp vụ:** Quản lý tài khoản nhân viên, danh mục sản phẩm Board Game (tồn kho, giá thuê/ngày, tình trạng bảo quản) và phiếu cho thuê (bắt buộc SĐT, tiền cọc, hạn trả $\ge$ ngày mai, cảnh báo quá hạn, lọc trạng thái `Chưa hoàn thành` / `Đã hoàn thành`).
- **Tài khoản Demo kiểm thử (pre-seeded):**
  - Email: `demo@boardrent.vn`
  - Mật khẩu: `Demo@2026` *(có nút Đăng nhập nhanh & Điền nhanh Demo trên màn hình chính)*
- **Danh sách thành viên nhóm (5 thành viên):**

| STT | Họ và Tên | MSSV | Vai trò | Phân công chính | Tỷ lệ đóng góp |
|---|---|---|---|---|---|
| 1 | **Nguyễn Thái Hoàng** | `24110228` | **Nhóm trưởng** | Kiến trúc hệ thống, Kubernetes AWS, Docker, HTTPS & CI/CD | 20% |
| 2 | **Nguyễn Đức Anh** | `24110202` | Thành viên | Giao diện Frontend UI/UX, Responsive & Command-K Search | 20% |
| 3 | **Nguyễn Trường Giang** | `24110222` | Thành viên | Backend Flask API, Xác thực Token HMAC & MySQL Database | 20% |
| 4 | **Hà Văn Hiếu** | `24110395` | Thành viên | Hạ tầng Terraform IaC, Security Group & Backup/Restore DB | 20% |
| 5 | **Hoàng Viết Hiếu** | `24110225` | Thành viên | Kiểm thử tự động Pytest (T1–T7), Load Test & Tài liệu/Chi phí | 20% |

---

## 2. Sơ đồ kiến trúc
Xem sơ đồ chi tiết tại [`docs/architecture.png`](docs/architecture.png):

```
[ Người dùng Internet ]
         │  HTTP :30091 (NodePort)
         ▼
[ AWS Security Group (chỉ mở 22, 80, 443, 30091) ]
         │
         ▼
[ Cụm Kubernetes 3 Node trên AWS EC2 (ap-southeast-2) ]
   ├── Control Plane (kube-apiserver, scheduler, controller-manager)
   └── Worker 1 & Worker 2
         ├── Deployment: boardrent-app (replicas: 2, podAntiAffinity)
         │      └── Flask + Gunicorn (:8080) | /health | /metrics | stdout logs
         └── Deployment: boardrent-mysql (MySQL 8.0, volume bền vững)
```

---

## 3. Công nghệ & Dịch vụ Cloud đã sử dụng
- **Frontend:** HTML5, CSS3 (bảng màu Xanh dương sáng tỷ lệ 60-30-10), JavaScript thuần (SPA).
- **Backend:** Python 3.12, Flask, Gunicorn, PyMySQL, xác thực PBKDF2-HMAC-SHA256 + Bearer Token HMAC stateless (chạy ổn định trên 2 Kubernetes Pods).
- **Database:** MySQL 8.0 (Production Docker/K8s) + SQLite fallback cho dev/test nhanh.
- **Cloud & DevOps:** AWS EC2 (Ubuntu, Region `ap-southeast-2`), Docker, Kubernetes (`Deployment`, `Service NodePort`, `Secret`), Terraform (`terraform/`), GitHub Actions CI/CD (`.github/workflows/ci-cd.yml`).

---

## 4. Cách chạy trên máy cá nhân

### Cách A: Chạy bằng Python trực tiếp (SQLite dev)
```bash
git clone https://github.com/Thaihoang2006/board-game-management.git
cd board-game-management
cp .env.example .env
pip install -r requirements.txt
python run.py
```
Truy cập: `http://localhost:8080` và kiểm tra trạng thái tại `http://localhost:8080/health`.

### Cách B: Chạy đầy đủ App + MySQL 8 bằng Docker Compose
```bash
cp .env.example .env
# Sửa SECRET_KEY và MYSQL_PASSWORD trong .env
docker compose up -d --build
```

---

## 5. Cách build Docker Image
```bash
docker build -t nthoang06/boardrent:v1.6 .
docker run --env-file .env -p 8080:8080 nthoang06/boardrent:v1.6
docker push nthoang06/boardrent:v1.6
```

---

## 6. Các bước triển khai lên AWS Kubernetes
1. **Mở cổng Security Group trên AWS:** Cho phép Inbound TCP `30091` (chạy song song không đụng cổng `30090` của BGO) và SSH `22`.
2. **Tạo Namespace & Secret (không lưu mật khẩu lên Git):**
```bash
kubectl apply -f k8s/namespace.yaml
kubectl create secret generic boardrent-secrets -n boardrent \
  --from-literal=SECRET_KEY="<chuoi-bi-mat-ngau-nhien>" \
  --from-literal=MYSQL_ROOT_PASSWORD="<mat-khau-root>" \
  --from-literal=MYSQL_USER="boardrent_user" \
  --from-literal=MYSQL_PASSWORD="<mat-khau-db>" \
  --from-literal=MYSQL_DATABASE="boardrent_db" \
  --from-literal=DATABASE_URL="mysql+pymysql://boardrent_user:<mat-khau-db>@boardrent-mysql:3306/boardrent_db"
```
3. **Triển khai MySQL bền vững & 2 Replica Web App:**
```bash
kubectl apply -f k8s/mysql.yaml
kubectl apply -f k8s/app.yaml
kubectl get pods,svc -n boardrent -o wide
```
4. **Truy cập URL công khai:** `http://<EC2-Public-IP>:30091`

*(Tùy chọn Hạ tầng bằng Terraform `+0,5 điểm`: xem thư mục `terraform/` với `terraform init && terraform plan`).*

---

## 7. Các biến môi trường cần cấu hình (`.env.example`)
| Biến | Ý nghĩa | Giá trị mẫu |
|---|---|---|
| `PORT` | Cổng chạy server Flask/Gunicorn | `8080` |
| `SECRET_KEY` | Khóa ký token xác thực stateless | *(chuỗi random, không đưa lên Git)* |
| `DATABASE_URL` | Chuỗi kết nối MySQL hoặc SQLite | `mysql+pymysql://user:pass@boardrent-mysql:3306/boardrent_db` |
| `MYSQL_ROOT_PASSWORD` | Mật khẩu root MySQL container | *(lưu trong K8s Secret)* |
| `AUTO_SEED_DEMO` | Tự tạo dữ liệu mẫu khi DB trống | `true` |

---

## 8. Kiểm thử, Giám sát Log, Sao lưu DB & Load Test
- **Chạy Unit/Integration Tests (T1–T7):**
  ```bash
  python -m pytest tests -v
  ```
- **Xem Log & Giám sát tài nguyên trên Cloud:**
  ```bash
  kubectl logs -n boardrent -l app=boardrent --tail=100
  kubectl top pods -n boardrent
  curl http://<EC2-IP>:30091/health
  curl http://<EC2-IP>:30091/metrics
  ```
- **Sao lưu & Khôi phục MySQL (`+0,25 điểm`):**
  ```bash
  bash scripts/backup_db.sh
  bash scripts/restore_db.sh backups/boardrent_backup_<timestamp>.sql
  ```
- **Kiểm thử tải (`+0,25 điểm`):**
  ```bash
  python scripts/load_test.py --url http://<EC2-IP>:30091 --requests 300 --concurrency 30
  ```

---

## 9. Ước tính chi phí hàng tháng & Dọn tài nguyên sau khi chấm

### Bảng ước tính chi phí giả định (AWS `ap-southeast-2`, 24/7)
| Tài nguyên | Cấu hình | Chi phí ước tính / tháng |
|---|---|---|
| 3x EC2 Instances | `t3.small` (hoặc `t2.micro` Free Tier) | ~\$0 (Free Tier) – \$45 |
| EBS Storage | 3x 20GB gp3 | ~\$6 |
| Data Transfer Out | ~10GB/tháng | ~\$1 |
| **Tổng (khi dùng chung cluster / dừng sau demo)** | Tắt EC2 khi không chấm | **~ \$2 – \$10 / tháng** |

### Xóa toàn bộ tài nguyên khi kết thúc chấm bài
```bash
# Xóa app & database khỏi cụm Kubernetes
kubectl delete namespace boardrent

# Hoặc nếu tạo hạ tầng mới bằng Terraform:
cd terraform && terraform destroy -auto-approve
```
