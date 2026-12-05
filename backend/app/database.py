"""
SQLite storage for generation history (Member 5).
SQLite is built into Python: nothing to install. The file is backend/smartplot.db.
"""
import json
import sqlite3
from datetime import datetime
from pathlib import Path

DB_PATH = Path(__file__).resolve().parents[1] / "smartplot.db"


def _connect():
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        """CREATE TABLE IF NOT EXISTS generations (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               created_at TEXT NOT NULL,
               land_area REAL,
               best_layout TEXT,
               request_json TEXT NOT NULL,
               response_json TEXT NOT NULL
           )"""
    )
    return conn


def save_generation(request, response):
    best = next((l["id"] for l in response["layouts"] if l["rank"] == 1), None)
    with _connect() as conn:
        cur = conn.execute(
            "INSERT INTO generations (created_at, land_area, best_layout, request_json, response_json) VALUES (?, ?, ?, ?, ?)",
            (datetime.now().isoformat(timespec="seconds"), response["land_area"], best,
             json.dumps(request), json.dumps(response, ensure_ascii=False)),
        )
        return cur.lastrowid


def list_generations(limit=20):
    with _connect() as conn:
        rows = conn.execute(
            "SELECT id, created_at, land_area, best_layout FROM generations ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    return [{"id": r[0], "created_at": r[1], "land_area": r[2], "best_layout": r[3]} for r in rows]


def get_generation(gen_id):
    with _connect() as conn:
        row = conn.execute("SELECT response_json FROM generations WHERE id = ?", (gen_id,)).fetchone()
    return json.loads(row[0]) if row else None
