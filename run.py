"""Local development entry point for BoardRent Cloud."""
from backend.app import app
from backend.config import Config

if __name__ == "__main__":
    print("=" * 56)
    print(f"  {Config.APP_NAME} is launching...")
    print(f"  Local URL : http://localhost:{Config.PORT}")
    print(f"  Health    : http://localhost:{Config.PORT}/health")
    print(f"  Metrics   : http://localhost:{Config.PORT}/metrics")
    print("=" * 56)
    app.run(host=Config.HOST, port=Config.PORT, debug=False)
