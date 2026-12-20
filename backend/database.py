"""Database abstraction supporting MySQL (production) and SQLite (dev/test)."""
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse, unquote

try:
    import pymysql
    import pymysql.cursors
except ImportError:
    pymysql = None

from backend.auth import hash_password


class Database:
    """Thread-safe lightweight wrapper over MySQL and SQLite."""

    def __init__(self, db_url: Optional[str] = None):
        self.base_dir = Path(__file__).resolve().parent.parent
        self.db_url = db_url or "sqlite:///boardrent_dev.db"
        self.is_mysql = self._detect_mysql(self.db_url)
        self._mem_conn: Optional[sqlite3.Connection] = None

    @staticmethod
    def _detect_mysql(url: str) -> bool:
        return url.startswith("mysql:") or url.startswith("mysql+pymysql:")

    def configure(self, db_url: str) -> None:
        """Reconfigure database URL (useful in tests or app factory)."""
        if self._mem_conn is not None:
            self._mem_conn.close()
            self._mem_conn = None
        self.db_url = db_url
        self.is_mysql = self._detect_mysql(db_url)

    def get_connection(self):
        """Open a DB connection with dictionary-style rows."""
        if self.is_mysql:
            if pymysql is None:
                raise RuntimeError("PyMySQL is required for MySQL connections")
            parsed = urlparse(self.db_url.replace("mysql+pymysql://", "mysql://", 1))
            return pymysql.connect(
                host=parsed.hostname or "localhost",
                port=parsed.port or 3306,
                user=unquote(parsed.username or "root"),
                password=unquote(parsed.password or ""),
                database=(parsed.path or "/boardrent_db").lstrip("/"),
                charset="utf8mb4",
                cursorclass=pymysql.cursors.DictCursor,
                autocommit=False,
                connect_timeout=5,
            )

        sqlite_path = self.db_url.replace("sqlite:///", "", 1)
        if sqlite_path == ":memory:":
            if self._mem_conn is None:
                self._mem_conn = sqlite3.connect(":memory:", check_same_thread=False)
                self._mem_conn.row_factory = sqlite3.Row
                self._mem_conn.execute("PRAGMA foreign_keys = ON")
            return self._mem_conn

        db_file = Path(sqlite_path) if os.path.isabs(sqlite_path) else (self.base_dir / sqlite_path)
        db_file.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(db_file), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def _adapt_sql(self, query: str) -> str:
        return query if self.is_mysql else query.replace("%s", "?")

    @staticmethod
    def _row_to_dict(row: Any) -> Optional[Dict[str, Any]]:
        if row is None:
            return None
        return dict(row) if isinstance(row, sqlite3.Row) else row

    def fetch_one(self, query: str, params: Tuple[Any, ...] = ()) -> Optional[Dict[str, Any]]:
        conn = self.get_connection()
        is_mem = (not self.is_mysql) and (self.db_url == "sqlite:///:memory:")
        try:
            cur = conn.cursor()
            cur.execute(self._adapt_sql(query), params)
            row = cur.fetchone()
            cur.close()
            return self._row_to_dict(row)
        finally:
            if not is_mem:
                conn.close()

    def fetch_all(self, query: str, params: Tuple[Any, ...] = ()) -> List[Dict[str, Any]]:
        conn = self.get_connection()
        is_mem = (not self.is_mysql) and (self.db_url == "sqlite:///:memory:")
        try:
            cur = conn.cursor()
            cur.execute(self._adapt_sql(query), params)
            rows = cur.fetchall()
            cur.close()
            return [self._row_to_dict(r) for r in rows]
        finally:
            if not is_mem:
                conn.close()

    def execute(self, query: str, params: Tuple[Any, ...] = ()) -> int:
        conn = self.get_connection()
        is_mem = (not self.is_mysql) and (self.db_url == "sqlite:///:memory:")
        try:
            cur = conn.cursor()
            cur.execute(self._adapt_sql(query), params)
            last_id = cur.lastrowid if hasattr(cur, "lastrowid") else 0
            conn.commit()
            cur.close()
            return int(last_id or 0)
        except Exception:
            conn.rollback()
            raise
        finally:
            if not is_mem:
                conn.close()

    def ping(self) -> bool:
        """Verify live database connectivity for /health check."""
        row = self.fetch_one("SELECT 1 AS ok")
        return bool(row and row.get("ok") == 1)

    def create_tables(self) -> None:
        """Initialize schema idempotently for both MySQL and SQLite."""
        pk = "INT AUTO_INCREMENT PRIMARY KEY" if self.is_mysql else "INTEGER PRIMARY KEY AUTOINCREMENT"
        ts = "TIMESTAMP DEFAULT CURRENT_TIMESTAMP" if self.is_mysql else "TEXT DEFAULT CURRENT_TIMESTAMP"
        engine_suffix = " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci" if self.is_mysql else ""

        statements = [
            f"""
            CREATE TABLE IF NOT EXISTS users (
                id {pk},
                full_name VARCHAR(120) NOT NULL,
                email VARCHAR(160) NOT NULL UNIQUE,
                password_hash VARCHAR(255) NOT NULL,
                role VARCHAR(32) NOT NULL DEFAULT 'staff',
                created_at {ts}
            ){engine_suffix}
            """,
            f"""
            CREATE TABLE IF NOT EXISTS board_games (
                id {pk},
                name VARCHAR(160) NOT NULL,
                category VARCHAR(80) NOT NULL DEFAULT 'Chiến thuật',
                players_range VARCHAR(40) NOT NULL DEFAULT '2-4 người',
                description TEXT,
                daily_price INT NOT NULL DEFAULT 30000,
                total_qty INT NOT NULL DEFAULT 1,
                available_qty INT NOT NULL DEFAULT 1,
                status VARCHAR(32) NOT NULL DEFAULT 'available',
                created_by INT NULL,
                created_at {ts},
                updated_at {ts}
            ){engine_suffix}
            """,
            f"""
            CREATE TABLE IF NOT EXISTS rentals (
                id {pk},
                game_id INT NOT NULL,
                borrower_name VARCHAR(140) NOT NULL,
                borrower_phone VARCHAR(40) NOT NULL DEFAULT '',
                quantity INT NOT NULL DEFAULT 1,
                deposit_amount INT NOT NULL DEFAULT 0,
                due_date VARCHAR(20) NOT NULL,
                note TEXT,
                status VARCHAR(32) NOT NULL DEFAULT 'pending',
                returned_at VARCHAR(32) NULL,
                created_by INT NULL,
                created_at {ts},
                updated_at {ts},
                FOREIGN KEY (game_id) REFERENCES board_games(id) ON DELETE RESTRICT
            ){engine_suffix}
            """,
        ]
        for stmt in statements:
            self.execute(stmt)

        # Idempotent schema upgrade for existing databases created before deposit_amount
        if self.is_mysql:
            has_col = self.fetch_one("SHOW COLUMNS FROM rentals LIKE 'deposit_amount'")
            if not has_col:
                self.execute("ALTER TABLE rentals ADD COLUMN deposit_amount INT NOT NULL DEFAULT 0")
        else:
            cols = [c["name"] for c in self.fetch_all("PRAGMA table_info(rentals)")]
            if "deposit_amount" not in cols:
                self.execute("ALTER TABLE rentals ADD COLUMN deposit_amount INT NOT NULL DEFAULT 0")

    def seed_demo_data(self) -> bool:
        """Seed sample accounts, 10 board games, and rental tickets only if DB is empty."""
        count_row = self.fetch_one("SELECT COUNT(*) AS cnt FROM users")
        if count_row and int(count_row["cnt"]) > 0:
            return False

        demo_pass = os.getenv("DEMO_ACCOUNT_PASSWORD", "Demo@2026")
        demo_uid = self.execute(
            "INSERT INTO users (full_name, email, password_hash, role) VALUES (%s, %s, %s, %s)",
            ("Quản Lý Demo", "demo@boardrent.vn", hash_password(demo_pass), "admin"),
        )

        sample_games = [
            ("Catan 3D", "Chiến thuật", "3-4 người", "Bộ mô hình 3D kèm mở rộng Seafarers, đủ 95 quân gỗ và thẻ tài nguyên.", 65000, 4, 3, "available"),
            ("Splendor", "Gia đình", "2-4 người", "Kèm đủ 40 chip đá quý nặng tay và 90 thẻ bài tinh luyện bọc sleeve.", 45000, 5, 4, "available"),
            ("Undercover", "Party", "4-12 người", "Bộ thẻ chủ đề 250 từ khóa, phù hợp chơi nhóm đông.", 30000, 6, 6, "available"),
            ("Ludo Classic", "Cổ điển", "2-4 người", "Bàn gỗ gập size lớn kèm 16 quân ngựa nam châm và 2 xúc xắc.", 25000, 4, 4, "available"),
            ("Werewolf Ultimate", "Party", "5-20 người", "Bản Deluxe 75 lá nhân vật có sẵn hộp thiếc bảo quản.", 35000, 3, 3, "available"),
            ("Exploding Kittens", "Giải trí", "2-5 người", "Bản gốc kèm mở rộng Imploding Kittens, bài đã bọc bảo vệ.", 30000, 5, 5, "available"),
            ("Ticket to Ride: Europe", "Chiến thuật", "2-5 người", "Bản đồ châu Âu kèm đủ 240 mô hình toa tàu và thẻ tuyến đường.", 60000, 2, 0, "out_of_stock"),
            ("7 Wonders", "Chiến thuật", "3-7 người", "Bản 2nd Edition đầy đủ đồng xu kim loại và bảng kỳ quan cứng.", 55000, 3, 3, "available"),
            ("Coup", "Tâm lý", "2-6 người", "Nhanh gọn 15 phút/ván, phù hợp quán cà phê và sự kiện CLB.", 25000, 4, 4, "available"),
            ("Uno Flip!", "Gia đình", "2-10 người", "Bài 2 mặt Sáng/Tối mới 99%, hộp nhựa chống nước.", 20000, 5, 5, "available"),
        ]

        game_ids: List[int] = []
        for g in sample_games:
            gid = self.execute(
                """
                INSERT INTO board_games
                    (name, category, players_range, description, daily_price, total_qty, available_qty, status, created_by)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (*g, demo_uid),
            )
            game_ids.append(gid)

        today = datetime.now(timezone.utc).date()
        sample_rentals = [
            (game_ids[0], "Nguyễn Minh Tuấn", "0912345678", 1, 300000, (today + timedelta(days=2)).isoformat(), "Thuê chơi cuối tuần nhóm K68", "pending", None),
            (game_ids[1], "Trần Thu Hà", "0987654321", 1, 200000, (today + timedelta(days=1)).isoformat(), "Đã nhận tiền mặt tại quầy", "pending", None),
            (game_ids[6], "CLB Kỹ Năng IT", "0905112233", 2, 500000, (today - timedelta(days=1)).isoformat(), "Thuê sự kiện giao lưu tân sinh viên (Quá hạn)", "pending", None),
            (game_ids[4], "Lê Quốc Bảo", "0934998877", 1, 150000, (today - timedelta(days=2)).isoformat(), "Đã kiểm đủ 75 lá khi nhận lại", "completed", (today - timedelta(days=1)).isoformat()),
        ]
        for r in sample_rentals:
            self.execute(
                """
                INSERT INTO rentals
                    (game_id, borrower_name, borrower_phone, quantity, deposit_amount, due_date, note, status, returned_at, created_by)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (*r, demo_uid),
            )
        return True


db = Database()
