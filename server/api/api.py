"""CAD 刷题后端（SQLite 存储，仅用标准库）。

接口：
  GET  /api/health                        健康检查
  GET  /api/banks                         全部题库（含题目）
  GET  /api/banks/<id>                    单个题库（含题目）
  GET  /api/banks/<id>/questions/<n>      第 n 题（n 从 1 开始，即题库中的序号）
  GET  /api/data                          全部进度记录 {key: value_json_string}
  PUT  /api/data/<key>                    保存一条进度记录（key 以 cadquiz.v1. 开头）

命令行：
  python api.py                           启动服务（默认）
  python api.py import-banks <banks.js>   导入 build_data.py 生成的 banks.js
                                          会替换题库内容，不影响进度记录
"""
import json
import os
import sqlite3
import sys
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

DB_PATH = os.environ.get("DB_PATH", "/data/cadquiz.db")
PORT = int(os.environ.get("PORT", "8000"))
KEY_PREFIX = "cadquiz.v1."
MAX_KEY_LEN = 200
MAX_BODY = 1_000_000  # 1 MB，单条进度记录远小于此

SCHEMA = """
CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS banks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    source TEXT NOT NULL,
    position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    bank_id TEXT NOT NULL REFERENCES banks(id),
    seq INTEGER NOT NULL,
    data TEXT NOT NULL,
    UNIQUE (bank_id, seq)
);
"""

_write_lock = threading.Lock()


@contextmanager
def db():
    conn = sqlite3.connect(DB_PATH)
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    with db() as conn:
        conn.executescript(SCHEMA)


def read_banks_js(path):
    """解析 build_data.py 生成的 banks.js：window.BANKS = [...];"""
    with open(path, encoding="utf-8") as f:
        text = f.read()
    marker = "window.BANKS = "
    start = text.index(marker) + len(marker)
    body = text[start:].strip()
    if body.endswith(";"):
        body = body[:-1]
    return json.loads(body)


def import_banks(path):
    banks = read_banks_js(path)
    init_db()
    with _write_lock, db() as conn:
        conn.execute("DELETE FROM questions")
        conn.execute("DELETE FROM banks")
        total = 0
        for pos, bank in enumerate(banks):
            conn.execute(
                "INSERT INTO banks (id, name, source, position) VALUES (?, ?, ?, ?)",
                (bank["id"], bank["name"], bank["source"], pos),
            )
            for seq, q in enumerate(bank["questions"], 1):
                conn.execute(
                    "INSERT INTO questions (id, bank_id, seq, data) VALUES (?, ?, ?, ?)",
                    (q["id"], bank["id"], seq, json.dumps(q, ensure_ascii=False)),
                )
                total += 1
    print(f"imported {len(banks)} banks, {total} questions from {path}", flush=True)


def bank_with_questions(conn, bank_id):
    row = conn.execute(
        "SELECT id, name, source FROM banks WHERE id = ?", (bank_id,)
    ).fetchone()
    if row is None:
        return None
    rows = conn.execute(
        "SELECT data FROM questions WHERE bank_id = ? ORDER BY seq", (bank_id,)
    ).fetchall()
    return {"id": row[0], "name": row[1], "source": row[2],
            "questions": [json.loads(r[0]) for r in rows]}


class Handler(BaseHTTPRequestHandler):
    server_version = "cadquiz-api/2.0"

    def _send(self, code, payload=None):
        body = b"" if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _path(self):
        return unquote(self.path.split("?", 1)[0])

    def do_GET(self):
        path = self._path()
        if path == "/api/health":
            return self._send(200, {"ok": True})

        if path == "/api/banks":
            with db() as conn:
                ids = [r[0] for r in conn.execute("SELECT id FROM banks ORDER BY position")]
                banks = [bank_with_questions(conn, i) for i in ids]
            return self._send(200, banks)

        if path.startswith("/api/banks/"):
            parts = path[len("/api/banks/"):].strip("/").split("/")
            if len(parts) == 1:
                with db() as conn:
                    bank = bank_with_questions(conn, parts[0])
                return self._send(200, bank) if bank else self._send(404, {"error": "bank not found"})
            if len(parts) == 3 and parts[1] == "questions" and parts[2].isdigit():
                bank_id, seq = parts[0], int(parts[2])
                with db() as conn:
                    bank = conn.execute("SELECT id, name, source FROM banks WHERE id = ?", (bank_id,)).fetchone()
                    if bank is None:
                        return self._send(404, {"error": "bank not found"})
                    total = conn.execute("SELECT COUNT(*) FROM questions WHERE bank_id = ?", (bank_id,)).fetchone()[0]
                    row = conn.execute(
                        "SELECT data FROM questions WHERE bank_id = ? AND seq = ?", (bank_id, seq)
                    ).fetchone()
                if row is None:
                    return self._send(404, {"error": "question not found"})
                return self._send(200, {
                    "bank": {"id": bank[0], "name": bank[1], "source": bank[2]},
                    "seq": seq,
                    "total": total,
                    "question": json.loads(row[0]),
                })
            return self._send(404, {"error": "not found"})

        if path == "/api/data":
            with db() as conn:
                rows = conn.execute("SELECT key, value FROM kv").fetchall()
            return self._send(200, {k: v for k, v in rows})

        return self._send(404, {"error": "not found"})

    def do_PUT(self):
        path = self._path()
        prefix = "/api/data/"
        if not path.startswith(prefix):
            return self._send(404, {"error": "not found"})
        key = path[len(prefix):]
        if not key.startswith(KEY_PREFIX) or len(key) > MAX_KEY_LEN:
            return self._send(400, {"error": "invalid key"})

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self._send(400, {"error": "bad Content-Length"})
        if length <= 0:
            return self._send(400, {"error": "empty body"})
        if length > MAX_BODY:
            return self._send(413, {"error": "body too large"})

        raw = self.rfile.read(length).decode("utf-8", errors="replace")
        try:
            json.loads(raw)
        except json.JSONDecodeError:
            return self._send(400, {"error": "body must be JSON"})

        with _write_lock, db() as conn:
            conn.execute(
                "INSERT INTO kv (key, value, updated_at) VALUES (?, ?, datetime('now')) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                (key, raw),
            )
        return self._send(200, {"ok": True})

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args), flush=True)


def serve():
    init_db()
    print(f"cadquiz api listening on :{PORT}, db={DB_PATH}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "import-banks":
        import_banks(sys.argv[2])
    else:
        serve()
