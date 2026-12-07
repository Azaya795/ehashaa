"""
Storage for generation history (Member 5).

  SUPABASE_URL + SUPABASE_SERVICE_KEY in backend/.env  -> Supabase (table: docs/supabase.sql, JSONB columns)
  otherwise                                            -> SQLite file backend/smartplot.db, nothing to install
"""
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import httpx

DB_PATH = Path(__file__).resolve().parents[1] / "smartplot.db"
SUMMARY = ("id", "created_at", "land_area", "best_layout")


def backend():
    return "supabase" if os.getenv("SUPABASE_URL", "").strip() and os.getenv("SUPABASE_SERVICE_KEY", "").strip() else "sqlite"


def _supabase(method, **kwargs):
    key = os.getenv("SUPABASE_SERVICE_KEY").strip()
    headers = {"apikey": key, "Prefer": "return=representation"}
    if key.startswith("eyJ"):  # older service_role keys are JWTs; new sb_secret_ keys go only in "apikey"
        headers["Authorization"] = f"Bearer {key}"
    response = httpx.request(method, os.getenv("SUPABASE_URL").strip().rstrip("/") + "/rest/v1/generations",
                             headers=headers, timeout=8, **kwargs)
    response.raise_for_status()
    return response.json()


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
    """Returns the new id, or None if Supabase is unreachable (the user still gets the layouts)."""
    best = next((l["id"] for l in response["layouts"] if l["rank"] == 1), None)
    if backend() == "supabase":
        try:
            rows = _supabase("POST", params={"select": "id"}, json={
                "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "land_area": response["land_area"],
                "best_layout": best, "request": request, "response": response})
            return rows[0]["id"]
        except (httpx.HTTPError, ValueError, LookupError) as exc:
            print(f"[database] Supabase save failed: {exc}")
            return None
    with _connect() as conn:
        cur = conn.execute(
            "INSERT INTO generations (created_at, land_area, best_layout, request_json, response_json) VALUES (?, ?, ?, ?, ?)",
            (datetime.now().isoformat(timespec="seconds"), response["land_area"], best,
             json.dumps(request), json.dumps(response, ensure_ascii=False)),
        )
        return cur.lastrowid


def list_generations(limit=20):
    if backend() == "supabase":
        return _supabase("GET", params={"select": ",".join(SUMMARY), "order": "id.desc", "limit": limit})
    with _connect() as conn:
        rows = conn.execute(
            "SELECT id, created_at, land_area, best_layout FROM generations ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    return [dict(zip(SUMMARY, r)) for r in rows]


def get_generation(gen_id):
    if backend() == "supabase":
        rows = _supabase("GET", params={"select": "response", "id": f"eq.{gen_id}"})
        return rows[0]["response"] if rows else None
    with _connect() as conn:
        row = conn.execute("SELECT response_json FROM generations WHERE id = ?", (gen_id,)).fetchone()
    return json.loads(row[0]) if row else None
