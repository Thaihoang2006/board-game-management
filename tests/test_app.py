"""Automated tests covering T1-T7 for BoardRent Cloud."""
from datetime import datetime, timedelta, timezone
import pytest
from backend.app import create_app


def _day_offset(days: int) -> str:
    return (datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=days)).isoformat()


@pytest.fixture()
def client(tmp_path):
    db_file = tmp_path / "test_boardrent.db"
    app = create_app(db_url=f"sqlite:///{db_file}", auto_seed=True)
    app.config["TESTING"] = True
    with app.test_client() as test_client:
        yield test_client, str(db_file)


def _auth_header(client_obj):
    res = client_obj.post("/api/auth/login", json={
        "email": "demo@boardrent.vn",
        "password": "Demo@2026",
    })
    assert res.status_code == 200
    token = res.get_json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_t1_t5_health_and_metrics(client):
    c, _ = client
    r = c.get("/health")
    assert r.status_code == 200
    body = r.get_json()
    assert body["status"] == "ok"
    assert body["database"] == "connected"

    m = c.get("/metrics")
    assert m.status_code == 200
    assert m.get_json()["board_games_count"] == 10

    prom = c.get("/metrics?format=prometheus")
    assert prom.status_code == 200
    assert "boardrent_http_requests_total" in prom.get_data(as_text=True)


def test_t2_register_login_and_auth_guard(client):
    c, _ = client
    # Protected endpoint blocked without token
    unauth = c.get("/api/games")
    assert unauth.status_code == 401

    # Register new account
    reg = c.post("/api/auth/register", json={
        "full_name": "Sinh Viên Test",
        "email": "svtest@example.com",
        "password": "Password123",
    })
    assert reg.status_code == 201
    token = reg.get_json()["token"]

    me = c.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.get_json()["user"]["email"] == "svtest@example.com"


def test_t3_board_game_crud_and_rental_lifecycle(client):
    c, _ = client
    headers = _auth_header(c)

    # Create game
    created = c.post("/api/games", headers=headers, json={
        "name": "Azul Summer Pavilion",
        "category": "Gia đình",
        "players_range": "2-4 người",
        "description": "Đủ 132 viên gạch màu",
        "daily_price": 50000,
        "total_qty": 2,
    })
    assert created.status_code == 201
    game_id = created.get_json()["game"]["id"]

    # Rent 2 copies -> game becomes out_of_stock
    rental = c.post("/api/rentals", headers=headers, json={
        "game_id": game_id,
        "borrower_name": "Phạm Lan Anh",
        "borrower_phone": "0909111222",
        "deposit_amount": 300000,
        "quantity": 2,
        "due_date": _day_offset(5),
        "note": "Cọc tiền mặt",
    })
    assert rental.status_code == 201
    rental_id = rental.get_json()["rental"]["id"]

    # Filter out_of_stock
    oos = c.get("/api/games?status=out_of_stock", headers=headers).get_json()["games"]
    assert any(g["id"] == game_id and g["available_qty"] == 0 for g in oos)

    # Filter pending rentals (Chưa hoàn thành)
    pend = c.get("/api/rentals?status=pending", headers=headers).get_json()["rentals"]
    assert any(r["id"] == rental_id for r in pend)

    # Return rental -> restores stock & marks completed
    ret = c.post(f"/api/rentals/{rental_id}/return", headers=headers)
    assert ret.status_code == 200
    assert ret.get_json()["rental"]["status"] == "completed"

    comp = c.get("/api/rentals?status=completed", headers=headers).get_json()["rentals"]
    assert any(r["id"] == rental_id for r in comp)

    # Update game & delete game
    upd = c.put(f"/api/games/{game_id}", headers=headers, json={"daily_price": 55000, "total_qty": 3})
    assert upd.status_code == 200
    assert upd.get_json()["game"]["available_qty"] == 3

    deleted = c.delete(f"/api/games/{game_id}", headers=headers)
    assert deleted.status_code == 200


def test_t4_persistence_across_restart(tmp_path):
    db_file = tmp_path / "persist.db"
    app1 = create_app(db_url=f"sqlite:///{db_file}", auto_seed=True)
    with app1.test_client() as c1:
        headers = _auth_header(c1)
        res = c1.post("/api/games", headers=headers, json={
            "name": "Root: Marauder Expansion",
            "daily_price": 75000,
            "total_qty": 2,
        })
        assert res.status_code == 201

    # Simulate container/pod restart against the same database file
    app2 = create_app(db_url=f"sqlite:///{db_file}", auto_seed=True)
    with app2.test_client() as c2:
        headers = _auth_header(c2)
        games = c2.get("/api/games?q=Marauder", headers=headers).get_json()["games"]
        assert len(games) == 1
        assert games[0]["daily_price"] == 75000


def test_t6_invalid_inputs_handled_safely(client):
    c, _ = client
    headers = _auth_header(c)

    bad_game = c.post("/api/games", headers=headers, json={"name": "", "daily_price": -100, "total_qty": 0})
    assert bad_game.status_code == 400
    assert "error" in bad_game.get_json()

    bad_rental = c.post("/api/rentals", headers=headers, json={
        "game_id": 99999,
        "borrower_name": "A",
        "borrower_phone": "0912345678",
        "deposit_amount": 200000,
        "due_date": "not-a-date",
    })
    assert bad_rental.status_code == 400
    assert "error" in bad_rental.get_json()

    missing_phone = c.post("/api/rentals", headers=headers, json={
        "game_id": 1,
        "borrower_name": "Nguyễn Văn B",
        "borrower_phone": "",
        "deposit_amount": 200000,
        "due_date": _day_offset(3),
    })
    assert missing_phone.status_code == 400

    missing_deposit = c.post("/api/rentals", headers=headers, json={
        "game_id": 1,
        "borrower_name": "Nguyễn Văn B",
        "borrower_phone": "0912345678",
        "deposit_amount": 0,
        "due_date": _day_offset(3),
    })
    assert missing_deposit.status_code == 400

    today_due = c.post("/api/rentals", headers=headers, json={
        "game_id": 1,
        "borrower_name": "Nguyễn Văn B",
        "borrower_phone": "0912345678",
        "deposit_amount": 200000,
        "due_date": _day_offset(0),
    })
    assert today_due.status_code == 400

    past_due = c.post("/api/rentals", headers=headers, json={
        "game_id": 1,
        "borrower_name": "Nguyễn Văn B",
        "borrower_phone": "0912345678",
        "deposit_amount": 200000,
        "due_date": _day_offset(-1),
    })
    assert past_due.status_code == 400
