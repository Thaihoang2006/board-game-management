"""Flask application factory, REST APIs, health check, metrics, and structured logging."""
import logging
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from functools import wraps
from pathlib import Path
from typing import Any, Dict, Optional

from flask import Flask, g, jsonify, request, send_from_directory

from backend.auth import create_access_token, decode_access_token, hash_password, verify_password
from backend.config import Config
from backend.database import db

START_TIME = time.time()
METRICS: Dict[str, Any] = {
    "total_requests": 0,
    "error_4xx": 0,
    "error_5xx": 0,
    "latency_sum_ms": 0.0,
}

logger = logging.getLogger("boardrent")
if not logger.handlers:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(message)s"))
    logger.addHandler(handler)
logger.setLevel(logging.INFO)


def _get_memory_mb() -> float:
    """Read current process RSS memory in MB (Linux /proc fallback safe on Windows)."""
    status_file = Path("/proc/self/status")
    if status_file.exists():
        for line in status_file.read_text(encoding="utf-8", errors="ignore").splitlines():
            if line.startswith("VmRSS:"):
                parts = line.split()
                if len(parts) >= 2 and parts[1].isdigit():
                    return round(int(parts[1]) / 1024.0, 2)
    return 0.0


def _derive_game_status(total_qty: int, available_qty: int, requested_status: Optional[str] = None) -> str:
    if requested_status == "maintenance":
        return "maintenance"
    return "available" if available_qty > 0 else "out_of_stock"


VN_TZ = timezone(timedelta(hours=7))


def _vn_today():
    return datetime.now(VN_TZ).date()


def _parse_due_date(date_str: str):
    try:
        return datetime.strptime(date_str, "%Y-%m-%d").date()
    except (ValueError, TypeError):
        return None


def _validate_phone(phone_str: str) -> bool:
    digits = re.sub(r"[\s\-\.\+()]", "", phone_str or "")
    return bool(re.fullmatch(r"\d{8,15}", digits))


def _validate_rental_fields(
    borrower_name: str,
    borrower_phone: str,
    due_date: str,
    raw_deposit: Any,
    require_future_due: bool = True,
):
    """Validate required rental contact, due date (>= tomorrow), and deposit fields."""
    if len(borrower_name) < 2:
        return None, "Tên người thuê phải có ít nhất 2 ký tự"
    if not _validate_phone(borrower_phone):
        return None, "Vui lòng nhập số điện thoại hợp lệ (8-15 chữ số)"
    parsed_due = _parse_due_date(due_date)
    if not parsed_due:
        return None, "Hạn trả phải đúng định dạng YYYY-MM-DD"
    if require_future_due and parsed_due <= _vn_today():
        return None, "Hạn trả dự kiến phải lớn hơn ngày hiện tại ít nhất 1 ngày"
    try:
        deposit_amount = int(raw_deposit)
    except (ValueError, TypeError):
        return None, "Tiền cọc phải là số nguyên hợp lệ (VNĐ)"
    if deposit_amount <= 0:
        return None, "Vui lòng nhập tiền cọc lớn hơn 0 VNĐ"
    return deposit_amount, None


def create_app(db_url: Optional[str] = None, auto_seed: Optional[bool] = None) -> Flask:
    """Build and configure the BoardRent Cloud Flask app."""
    frontend_dir = Path(__file__).resolve().parent.parent / "frontend"
    app = Flask(
        __name__,
        static_folder=str(frontend_dir / "static"),
        static_url_path="/static",
    )
    app.config["SECRET_KEY"] = Config.SECRET_KEY

    resolved_db = db_url or Config.get_database_url()
    db.configure(resolved_db)
    db.create_tables()

    should_seed = Config.AUTO_SEED_DEMO if auto_seed is None else auto_seed
    if should_seed:
        db.seed_demo_data()

    def require_auth(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            header = request.headers.get("Authorization", "")
            token = header[7:].strip() if header.startswith("Bearer ") else ""
            payload = decode_access_token(token, app.config["SECRET_KEY"])
            if not payload:
                return jsonify({"error": "Phiên đăng nhập không hợp lệ hoặc đã hết hạn"}), 401
            g.current_user = payload
            return fn(*args, **kwargs)
        return wrapper

    @app.before_request
    def _track_request_start():
        g.req_start = time.perf_counter()
        g.current_user = None

    @app.after_request
    def _track_request_end(response):
        elapsed_ms = round((time.perf_counter() - getattr(g, "req_start", time.perf_counter())) * 1000, 2)
        METRICS["total_requests"] += 1
        METRICS["latency_sum_ms"] += elapsed_ms
        if 400 <= response.status_code < 500:
            METRICS["error_4xx"] += 1
        elif response.status_code >= 500:
            METRICS["error_5xx"] += 1

        if request.path != "/static" and not request.path.startswith("/static/"):
            uid = g.current_user.get("user_id") if getattr(g, "current_user", None) else "-"
            logger.info("%s %s -> %s (%.2fms) user=%s", request.method, request.path, response.status_code, elapsed_ms, uid)
        return response

    @app.errorhandler(404)
    def _not_found(_err):
        if request.path.startswith("/api/"):
            return jsonify({"error": "Không tìm thấy tài nguyên yêu cầu"}), 404
        return send_from_directory(str(frontend_dir), "index.html")

    @app.errorhandler(500)
    def _internal_error(err):
        logger.error("Unhandled server error on %s: %s", request.path, err)
        return jsonify({"error": "Lỗi hệ thống nội bộ"}), 500

    # ------------------------------------------------------------------
    # Frontend SPA entry
    # ------------------------------------------------------------------
    @app.route("/", methods=["GET"])
    def index():
        return send_from_directory(str(frontend_dir), "index.html")

    # ------------------------------------------------------------------
    # Health & Observability Endpoints (Required by Project T5 & T7)
    # ------------------------------------------------------------------
    @app.route("/health", methods=["GET"])
    @app.route("/api/health", methods=["GET"])
    def health():
        try:
            db_ok = db.ping()
        except Exception as exc:
            logger.error("Health check DB failure: %s", exc)
            return jsonify({
                "status": "error",
                "app": Config.APP_NAME,
                "version": Config.APP_VERSION,
                "database": "disconnected",
                "error": str(exc),
            }), 503

        return jsonify({
            "status": "ok" if db_ok else "degraded",
            "app": Config.APP_NAME,
            "version": Config.APP_VERSION,
            "database": "connected" if db_ok else "error",
            "db_backend": "mysql" if db.is_mysql else "sqlite",
            "uptime_seconds": round(time.time() - START_TIME, 1),
        }), 200

    @app.route("/metrics", methods=["GET"])
    @app.route("/api/metrics", methods=["GET"])
    def metrics():
        total = METRICS["total_requests"]
        avg_ms = round(METRICS["latency_sum_ms"] / total, 2) if total > 0 else 0.0
        games_cnt = db.fetch_one("SELECT COUNT(*) AS cnt FROM board_games") or {"cnt": 0}
        pending_cnt = db.fetch_one("SELECT COUNT(*) AS cnt FROM rentals WHERE status = 'pending'") or {"cnt": 0}
        mem_mb = _get_memory_mb()

        if request.args.get("format") == "prometheus":
            lines = [
                "# HELP boardrent_http_requests_total Total HTTP requests processed",
                "# TYPE boardrent_http_requests_total counter",
                f"boardrent_http_requests_total {total}",
                f"boardrent_http_errors_4xx_total {METRICS['error_4xx']}",
                f"boardrent_http_errors_5xx_total {METRICS['error_5xx']}",
                f"boardrent_http_latency_avg_ms {avg_ms}",
                f"boardrent_board_games_count {games_cnt['cnt']}",
                f"boardrent_pending_rentals_count {pending_cnt['cnt']}",
                f"boardrent_process_memory_mb {mem_mb}",
            ]
            return "\n".join(lines) + "\n", 200, {"Content-Type": "text/plain; charset=utf-8"}

        return jsonify({
            "total_requests": total,
            "error_4xx": METRICS["error_4xx"],
            "error_5xx": METRICS["error_5xx"],
            "avg_latency_ms": avg_ms,
            "uptime_seconds": round(time.time() - START_TIME, 1),
            "memory_rss_mb": mem_mb,
            "board_games_count": int(games_cnt["cnt"]),
            "pending_rentals_count": int(pending_cnt["cnt"]),
        })

    # ------------------------------------------------------------------
    # Authentication Endpoints (T2)
    # ------------------------------------------------------------------
    @app.route("/api/auth/register", methods=["POST"])
    def register():
        data = request.get_json(silent=True) or {}
        full_name = str(data.get("full_name", "")).strip()
        email = str(data.get("email", "")).strip().lower()
        password = str(data.get("password", ""))

        if len(full_name) < 2:
            return jsonify({"error": "Họ tên phải có ít nhất 2 ký tự"}), 400
        if "@" not in email or "." not in email.split("@")[-1]:
            return jsonify({"error": "Email không hợp lệ"}), 400
        if len(password) < 6:
            return jsonify({"error": "Mật khẩu phải từ 6 ký tự trở lên"}), 400

        existing = db.fetch_one("SELECT id FROM users WHERE email = %s", (email,))
        if existing:
            return jsonify({"error": "Email này đã được đăng ký"}), 400

        uid = db.execute(
            "INSERT INTO users (full_name, email, password_hash, role) VALUES (%s, %s, %s, %s)",
            (full_name, email, hash_password(password), "staff"),
        )
        token = create_access_token(
            {"user_id": uid, "email": email, "full_name": full_name, "role": "staff"},
            app.config["SECRET_KEY"],
            Config.TOKEN_TTL_SECONDS,
        )
        logger.info("User registered: %s (id=%s)", email, uid)
        return jsonify({
            "token": token,
            "user": {"id": uid, "full_name": full_name, "email": email, "role": "staff"},
        }), 201

    @app.route("/api/auth/login", methods=["POST"])
    def login():
        data = request.get_json(silent=True) or {}
        email = str(data.get("email", "")).strip().lower()
        password = str(data.get("password", ""))

        if not email or not password:
            return jsonify({"error": "Vui lòng nhập đầy đủ email và mật khẩu"}), 400

        user = db.fetch_one("SELECT * FROM users WHERE email = %s", (email,))
        if not user or not verify_password(password, user["password_hash"]):
            logger.warning("Failed login attempt for email=%s", email)
            return jsonify({"error": "Email hoặc mật khẩu không chính xác"}), 401

        token = create_access_token(
            {"user_id": user["id"], "email": user["email"], "full_name": user["full_name"], "role": user["role"]},
            app.config["SECRET_KEY"],
            Config.TOKEN_TTL_SECONDS,
        )
        return jsonify({
            "token": token,
            "user": {
                "id": user["id"],
                "full_name": user["full_name"],
                "email": user["email"],
                "role": user["role"],
            },
        })

    @app.route("/api/auth/me", methods=["GET"])
    @require_auth
    def me():
        return jsonify({"user": g.current_user})

    # ------------------------------------------------------------------
    # Dashboard Summary Stats
    # ------------------------------------------------------------------
    @app.route("/api/stats", methods=["GET"])
    @require_auth
    def get_stats():
        games = db.fetch_all("SELECT total_qty, available_qty, status FROM board_games")
        rentals = db.fetch_all("SELECT status, due_date, quantity FROM rentals")
        today_iso = datetime.now(timezone.utc).date().isoformat()

        total_titles = len(games)
        total_copies = sum(int(x["total_qty"]) for x in games)
        available_copies = sum(int(x["available_qty"]) for x in games)
        pending_rentals = [r for r in rentals if r["status"] == "pending"]
        overdue_rentals = [r for r in pending_rentals if r["due_date"] < today_iso]
        completed_rentals = [r for r in rentals if r["status"] == "completed"]

        return jsonify({
            "total_titles": total_titles,
            "total_copies": total_copies,
            "available_copies": available_copies,
            "rented_copies": max(0, total_copies - available_copies),
            "pending_rentals": len(pending_rentals),
            "overdue_rentals": len(overdue_rentals),
            "completed_rentals": len(completed_rentals),
        })

    # ------------------------------------------------------------------
    # Board Games CRUD (Products Inventory)
    # ------------------------------------------------------------------
    @app.route("/api/games", methods=["GET"])
    @require_auth
    def list_games():
        status_filter = request.args.get("status", "all").strip()
        search_q = request.args.get("q", "").strip().lower()
        category_filter = request.args.get("category", "all").strip()

        rows = db.fetch_all("SELECT * FROM board_games ORDER BY id DESC")
        filtered = []
        for r in rows:
            if status_filter != "all" and r["status"] != status_filter:
                continue
            if category_filter != "all" and r["category"] != category_filter:
                continue
            if search_q:
                hay = f"{r['name']} {r['category']} {r.get('description') or ''}".lower()
                if search_q not in hay:
                    continue
            filtered.append(r)

        return jsonify({"games": filtered})

    @app.route("/api/games", methods=["POST"])
    @require_auth
    def create_game():
        data = request.get_json(silent=True) or {}
        name = str(data.get("name", "")).strip()
        category = str(data.get("category", "Chiến thuật")).strip() or "Chiến thuật"
        players_range = str(data.get("players_range", "2-4 người")).strip() or "2-4 người"
        description = str(data.get("description", "")).strip()
        req_status = str(data.get("status", "available")).strip()

        if len(name) < 2:
            return jsonify({"error": "Tên board game phải có ít nhất 2 ký tự"}), 400
        try:
            daily_price = int(data.get("daily_price", 0))
            total_qty = int(data.get("total_qty", 1))
        except (ValueError, TypeError):
            return jsonify({"error": "Giá thuê và số lượng phải là số nguyên hợp lệ"}), 400

        if daily_price < 0:
            return jsonify({"error": "Giá thuê không được nhỏ hơn 0"}), 400
        if total_qty < 1 or total_qty > 1000:
            return jsonify({"error": "Số lượng bộ phải từ 1 đến 1000"}), 400

        status = _derive_game_status(total_qty, total_qty, req_status)
        gid = db.execute(
            """
            INSERT INTO board_games
                (name, category, players_range, description, daily_price, total_qty, available_qty, status, created_by)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (name, category, players_range, description, daily_price, total_qty, total_qty, status, g.current_user["user_id"]),
        )
        created = db.fetch_one("SELECT * FROM board_games WHERE id = %s", (gid,))
        return jsonify({"game": created}), 201

    @app.route("/api/games/<int:game_id>", methods=["PUT"])
    @require_auth
    def update_game(game_id: int):
        existing = db.fetch_one("SELECT * FROM board_games WHERE id = %s", (game_id,))
        if not existing:
            return jsonify({"error": "Không tìm thấy board game"}), 404

        data = request.get_json(silent=True) or {}
        name = str(data.get("name", existing["name"])).strip()
        category = str(data.get("category", existing["category"])).strip() or existing["category"]
        players_range = str(data.get("players_range", existing["players_range"])).strip() or existing["players_range"]
        description = str(data.get("description", existing.get("description") or "")).strip()
        req_status = str(data.get("status", existing["status"])).strip()

        if len(name) < 2:
            return jsonify({"error": "Tên board game phải có ít nhất 2 ký tự"}), 400
        try:
            daily_price = int(data.get("daily_price", existing["daily_price"]))
            total_qty = int(data.get("total_qty", existing["total_qty"]))
        except (ValueError, TypeError):
            return jsonify({"error": "Giá thuê và số lượng phải là số nguyên hợp lệ"}), 400

        if daily_price < 0:
            return jsonify({"error": "Giá thuê không được nhỏ hơn 0"}), 400

        currently_rented = int(existing["total_qty"]) - int(existing["available_qty"])
        if total_qty < currently_rented or total_qty < 1:
            return jsonify({
                "error": f"Tổng số lượng ({total_qty}) không được nhỏ hơn số bộ đang cho thuê ({currently_rented})"
            }), 400

        new_available = total_qty - currently_rented
        status = _derive_game_status(total_qty, new_available, req_status)
        now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

        db.execute(
            """
            UPDATE board_games
               SET name = %s, category = %s, players_range = %s, description = %s,
                   daily_price = %s, total_qty = %s, available_qty = %s, status = %s, updated_at = %s
             WHERE id = %s
            """,
            (name, category, players_range, description, daily_price, total_qty, new_available, status, now_str, game_id),
        )
        updated = db.fetch_one("SELECT * FROM board_games WHERE id = %s", (game_id,))
        return jsonify({"game": updated})

    @app.route("/api/games/<int:game_id>", methods=["DELETE"])
    @require_auth
    def delete_game(game_id: int):
        existing = db.fetch_one("SELECT * FROM board_games WHERE id = %s", (game_id,))
        if not existing:
            return jsonify({"error": "Không tìm thấy board game"}), 404

        active = db.fetch_one(
            "SELECT COUNT(*) AS cnt FROM rentals WHERE game_id = %s AND status = 'pending'",
            (game_id,),
        )
        if active and int(active["cnt"]) > 0:
            return jsonify({"error": "Không thể xóa board game đang có phiếu thuê chưa trả"}), 400

        db.execute("DELETE FROM rentals WHERE game_id = %s", (game_id,))
        db.execute("DELETE FROM board_games WHERE id = %s", (game_id,))
        return jsonify({"deleted": True, "id": game_id})

    # ------------------------------------------------------------------
    # Rentals CRUD (Pending / Completed status filtering)
    # ------------------------------------------------------------------
    @app.route("/api/rentals", methods=["GET"])
    @require_auth
    def list_rentals():
        status_filter = request.args.get("status", "all").strip()
        search_q = request.args.get("q", "").strip().lower()
        today_iso = datetime.now(timezone.utc).date().isoformat()

        rows = db.fetch_all(
            """
            SELECT r.*, b.name AS game_name, b.daily_price AS game_daily_price
              FROM rentals r
              JOIN board_games b ON b.id = r.game_id
             ORDER BY r.id DESC
            """
        )
        result = []
        for r in rows:
            is_overdue = r["status"] == "pending" and r["due_date"] < today_iso
            r["is_overdue"] = is_overdue
            if status_filter == "overdue":
                if not is_overdue:
                    continue
            elif status_filter != "all" and r["status"] != status_filter:
                continue
            if search_q:
                hay = f"{r['borrower_name']} {r.get('borrower_phone') or ''} {r['game_name']} {r.get('note') or ''}".lower()
                if search_q not in hay:
                    continue
            result.append(r)

        return jsonify({"rentals": result})

    @app.route("/api/rentals", methods=["POST"])
    @require_auth
    def create_rental():
        data = request.get_json(silent=True) or {}
        borrower_name = str(data.get("borrower_name", "")).strip()
        borrower_phone = str(data.get("borrower_phone", "")).strip()
        due_date = str(data.get("due_date", "")).strip()
        note = str(data.get("note", "")).strip()

        deposit_amount, err = _validate_rental_fields(borrower_name, borrower_phone, due_date, data.get("deposit_amount"))
        if err:
            return jsonify({"error": err}), 400
        try:
            game_id = int(data.get("game_id"))
            qty = int(data.get("quantity", 1))
        except (ValueError, TypeError):
            return jsonify({"error": "Mã board game và số lượng thuê không hợp lệ"}), 400

        if qty < 1:
            return jsonify({"error": "Số lượng thuê phải lớn hơn 0"}), 400

        game = db.fetch_one("SELECT * FROM board_games WHERE id = %s", (game_id,))
        if not game:
            return jsonify({"error": "Không tìm thấy board game được chọn"}), 404
        if game["status"] == "maintenance":
            return jsonify({"error": "Board game này đang tạm bảo trì, không thể cho thuê"}), 400
        if int(game["available_qty"]) < qty:
            return jsonify({"error": f"Kho chỉ còn {game['available_qty']} bộ '{game['name']}', không đủ cho thuê"}), 400

        new_avail = int(game["available_qty"]) - qty
        new_status = _derive_game_status(int(game["total_qty"]), new_avail, game["status"])
        now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

        db.execute(
            "UPDATE board_games SET available_qty = %s, status = %s, updated_at = %s WHERE id = %s",
            (new_avail, new_status, now_str, game_id),
        )
        rid = db.execute(
            """
            INSERT INTO rentals
                (game_id, borrower_name, borrower_phone, quantity, deposit_amount, due_date, note, status, created_by)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'pending', %s)
            """,
            (game_id, borrower_name, borrower_phone, qty, deposit_amount, due_date, note, g.current_user["user_id"]),
        )
        created = db.fetch_one(
            """
            SELECT r.*, b.name AS game_name, b.daily_price AS game_daily_price
              FROM rentals r
              JOIN board_games b ON b.id = r.game_id
             WHERE r.id = %s
            """,
            (rid,),
        )
        return jsonify({"rental": created}), 201

    @app.route("/api/rentals/<int:rental_id>", methods=["PUT"])
    @require_auth
    def update_rental(rental_id: int):
        existing = db.fetch_one("SELECT * FROM rentals WHERE id = %s", (rental_id,))
        if not existing:
            return jsonify({"error": "Không tìm thấy phiếu thuê"}), 404

        data = request.get_json(silent=True) or {}
        borrower_name = str(data.get("borrower_name", existing["borrower_name"])).strip()
        borrower_phone = str(data.get("borrower_phone", existing.get("borrower_phone") or "")).strip()
        due_date = str(data.get("due_date", existing["due_date"])).strip()
        note = str(data.get("note", existing.get("note") or "")).strip()
        new_status = str(data.get("status", existing["status"])).strip()
        raw_deposit = data.get("deposit_amount", existing.get("deposit_amount"))

        deposit_amount, err = _validate_rental_fields(
            borrower_name,
            borrower_phone,
            due_date,
            raw_deposit,
            require_future_due=(due_date != existing["due_date"]),
        )
        if err:
            return jsonify({"error": err}), 400
        if new_status not in ("pending", "completed"):
            return jsonify({"error": "Trạng thái phiếu thuê chỉ nhận 'pending' hoặc 'completed'"}), 400

        game = db.fetch_one("SELECT * FROM board_games WHERE id = %s", (existing["game_id"],))
        now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        returned_at = existing.get("returned_at")

        # Adjust inventory if status toggled
        if existing["status"] == "pending" and new_status == "completed":
            restored = min(int(game["total_qty"]), int(game["available_qty"]) + int(existing["quantity"]))
            g_status = _derive_game_status(int(game["total_qty"]), restored, game["status"])
            db.execute(
                "UPDATE board_games SET available_qty = %s, status = %s, updated_at = %s WHERE id = %s",
                (restored, g_status, now_str, game["id"]),
            )
            returned_at = datetime.now(timezone.utc).date().isoformat()
        elif existing["status"] == "completed" and new_status == "pending":
            if int(game["available_qty"]) < int(existing["quantity"]):
                return jsonify({"error": "Kho không đủ số lượng để mở lại phiếu thuê này"}), 400
            deducted = int(game["available_qty"]) - int(existing["quantity"])
            g_status = _derive_game_status(int(game["total_qty"]), deducted, game["status"])
            db.execute(
                "UPDATE board_games SET available_qty = %s, status = %s, updated_at = %s WHERE id = %s",
                (deducted, g_status, now_str, game["id"]),
            )
            returned_at = None

        db.execute(
            """
            UPDATE rentals
               SET borrower_name = %s, borrower_phone = %s, deposit_amount = %s, due_date = %s,
                   note = %s, status = %s, returned_at = %s, updated_at = %s
             WHERE id = %s
            """,
            (borrower_name, borrower_phone, deposit_amount, due_date, note, new_status, returned_at, now_str, rental_id),
        )
        updated = db.fetch_one(
            """
            SELECT r.*, b.name AS game_name, b.daily_price AS game_daily_price
              FROM rentals r
              JOIN board_games b ON b.id = r.game_id
             WHERE r.id = %s
            """,
            (rental_id,),
        )
        return jsonify({"rental": updated})

    @app.route("/api/rentals/<int:rental_id>/return", methods=["POST"])
    @require_auth
    def return_rental(rental_id: int):
        existing = db.fetch_one("SELECT * FROM rentals WHERE id = %s", (rental_id,))
        if not existing:
            return jsonify({"error": "Không tìm thấy phiếu thuê"}), 404
        if existing["status"] == "completed":
            return jsonify({"error": "Phiếu thuê này đã được đánh dấu hoàn thành trước đó"}), 400

        game = db.fetch_one("SELECT * FROM board_games WHERE id = %s", (existing["game_id"],))
        now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        today_str = datetime.now(timezone.utc).date().isoformat()
        restored = min(int(game["total_qty"]), int(game["available_qty"]) + int(existing["quantity"]))
        g_status = _derive_game_status(int(game["total_qty"]), restored, game["status"])

        db.execute(
            "UPDATE board_games SET available_qty = %s, status = %s, updated_at = %s WHERE id = %s",
            (restored, g_status, now_str, game["id"]),
        )
        db.execute(
            "UPDATE rentals SET status = 'completed', returned_at = %s, updated_at = %s WHERE id = %s",
            (today_str, now_str, rental_id),
        )
        updated = db.fetch_one(
            """
            SELECT r.*, b.name AS game_name, b.daily_price AS game_daily_price
              FROM rentals r
              JOIN board_games b ON b.id = r.game_id
             WHERE r.id = %s
            """,
            (rental_id,),
        )
        return jsonify({"rental": updated})

    @app.route("/api/rentals/<int:rental_id>", methods=["DELETE"])
    @require_auth
    def delete_rental(rental_id: int):
        existing = db.fetch_one("SELECT * FROM rentals WHERE id = %s", (rental_id,))
        if not existing:
            return jsonify({"error": "Không tìm thấy phiếu thuê"}), 404

        if existing["status"] == "pending":
            game = db.fetch_one("SELECT * FROM board_games WHERE id = %s", (existing["game_id"],))
            if game:
                restored = min(int(game["total_qty"]), int(game["available_qty"]) + int(existing["quantity"]))
                g_status = _derive_game_status(int(game["total_qty"]), restored, game["status"])
                now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
                db.execute(
                    "UPDATE board_games SET available_qty = %s, status = %s, updated_at = %s WHERE id = %s",
                    (restored, g_status, now_str, game["id"]),
                )

        db.execute("DELETE FROM rentals WHERE id = %s", (rental_id,))
        return jsonify({"deleted": True, "id": rental_id})

    return app


app = create_app()
