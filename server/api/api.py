"""CAD 刷题进度保存接口（SQLite 存储，仅用标准库）。

接口：
  GET  /api/data          -> 返回全部记录 {key: value_json_string}
  PUT  /api/data/<key>    -> 保存一条记录，body 为 JSON 字符串
  GET  /api/health        -> 健康检查

key 必须以 cadquiz.v1. 开头，与前端 localStorage 的键一致。
"""
import json
import os
import sqlite3
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

DB_PATH = os.environ.get("DB_PATH", "/data/cadquiz.db")
PORT = int(os.environ.get("PORT", "8000"))
KEY_PREFIX = "cadquiz.v1."
MAX_KEY_LEN = 200
MAX_BODY = 1_000_000  # 1 MB，单条记录远小于此

_write_lock = threading.Lock()


def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS kv ("
            " key TEXT PRIMARY KEY,"
            " value TEXT NOT NULL,"
            " updated_at TEXT NOT NULL DEFAULT (datetime('now'))"
            ")"
        )


class Handler(BaseHTTPRequestHandler):
    server_version = "cadquiz-api/1.0"

    def _send(self, code, payload=None):
        body = b"" if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _key_from_path(self):
        """从 /api/data/<key> 解析出 key；不匹配返回 None。"""
        path = self.path.split("?", 1)[0]
        prefix = "/api/data/"
        if not path.startswith(prefix):
            return None
        key = unquote(path[len(prefix):])
        return key or None

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/health":
            return self._send(200, {"ok": True})
        if path == "/api/data":
            with sqlite3.connect(DB_PATH) as conn:
                rows = conn.execute("SELECT key, value FROM kv").fetchall()
            return self._send(200, {k: v for k, v in rows})
        return self._send(404, {"error": "not found"})

    def do_PUT(self):
        key = self._key_from_path()
        if key is None:
            return self._send(404, {"error": "not found"})
        if not key.startswith(KEY_PREFIX) or len(key) > MAX_KEY_LEN:
            return self._send(400, {"error": "invalid key"})

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self._send(400, {"error": "bad Content-Length"})
        if length <= 0 or length > MAX_BODY:
            return self._send(413 if length > MAX_BODY else 400, {"error": "invalid body size"})

        raw = self.rfile.read(length).decode("utf-8", errors="replace")
        try:
            json.loads(raw)  # 只接受合法 JSON
        except json.JSONDecodeError:
            return self._send(400, {"error": "body must be JSON"})

        with _write_lock:
            with sqlite3.connect(DB_PATH) as conn:
                conn.execute(
                    "INSERT INTO kv (key, value, updated_at) VALUES (?, ?, datetime('now')) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                    (key, raw),
                )
        return self._send(200, {"ok": True})

    def log_message(self, fmt, *args):
        # 只打印简要日志到 stderr，便于 docker logs 查看
        print("%s - %s" % (self.address_string(), fmt % args), flush=True)


if __name__ == "__main__":
    init_db()
    print(f"cadquiz api listening on :{PORT}, db={DB_PATH}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
