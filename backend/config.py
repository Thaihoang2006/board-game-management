"""Application configuration loaded cleanly from environment variables."""
import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

_EPHEMERAL_DEV_KEY = secrets.token_hex(32)


class Config:
    """Runtime settings for BoardRent Cloud."""

    APP_NAME = "BoardRent Cloud"
    APP_VERSION = "1.0.0"
    APP_ENV = os.getenv("APP_ENV", "development")
    HOST = os.getenv("HOST", "0.0.0.0")
    PORT = int(os.getenv("PORT", "8080"))
    SECRET_KEY = os.getenv("SECRET_KEY") or _EPHEMERAL_DEV_KEY
    TOKEN_TTL_SECONDS = int(os.getenv("TOKEN_TTL_SECONDS", "86400"))
    AUTO_SEED_DEMO = os.getenv("AUTO_SEED_DEMO", "true").lower() in ("1", "true", "yes")

    @classmethod
    def get_database_url(cls) -> str:
        """Resolve DATABASE_URL or construct a MySQL URL from MYSQL_* variables."""
        explicit = os.getenv("DATABASE_URL")
        if explicit:
            return explicit
        mysql_host = os.getenv("MYSQL_HOST")
        if mysql_host:
            user = os.getenv("MYSQL_USER", "boardrent_user")
            password = os.getenv("MYSQL_PASSWORD", "")
            port = os.getenv("MYSQL_PORT", "3306")
            dbname = os.getenv("MYSQL_DATABASE", "boardrent_db")
            return f"mysql+pymysql://{user}:{password}@{mysql_host}:{port}/{dbname}"
        return f"sqlite:///{BASE_DIR / 'boardrent_dev.db'}"
