"""Serve only the personal quiz to a loopback SSH forward for this session."""
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import secrets

page = Path(__file__).with_name('CAD-233.html').read_bytes()
token = secrets.token_urlsafe(24)
class Quiz(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def do_GET(self):
        if self.path != '/' + token:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Type','text/html; charset=utf-8')
        self.send_header('Content-Length',str(len(page)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.end_headers()
        self.wfile.write(page)

with HTTPServer(('127.0.0.1', 18733),Quiz) as server:
    print('http://127.0.0.1:18733/'+token+'#/bank/snpro/q/1',flush=True)
    server.serve_forever()
