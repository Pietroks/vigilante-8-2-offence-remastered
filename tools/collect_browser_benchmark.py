"""Loopback-only sink for the opt-in browser test. No external telemetry."""
import json
import base64
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

DESTINATION = Path(__file__).resolve().parents[1] / 'assets_extracted' / 'diagnostics' / 'browser_benchmark.json'
ALLOWED = {'http://127.0.0.1:5173', 'http://localhost:5173'}


class Handler(BaseHTTPRequestHandler):
    def respond(self, code, body=b'{}'):
        self.send_response(code)
        origin = self.headers.get('Origin')
        if origin in ALLOWED:
            self.send_header('Access-Control-Allow-Origin', origin)
        self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.respond(204 if self.headers.get('Origin') in ALLOWED else 403, b'')

    def do_POST(self):
        if self.path != '/report' or self.headers.get('Origin') not in ALLOWED:
            return self.respond(403)
        try:
            length = int(self.headers.get('Content-Length', 0))
            if not 0 < length <= 2097152:
                return self.respond(413)
            report = json.loads(self.rfile.read(length))
            if not isinstance(report, dict) or report.get('schema') != 1 or report.get('test') != 'local-browser-scripted-driving':
                return self.respond(400)
            DESTINATION.parent.mkdir(parents=True, exist_ok=True)
            capture = report.pop('screenshot', None)
            if isinstance(capture, str) and capture.startswith('data:image/jpeg;base64,'):
                frame = base64.b64decode(capture.split(',', 1)[1], validate=True)
                if not frame.startswith(b'\xff\xd8'):
                    return self.respond(400)
                image_path = DESTINATION.with_name('browser_benchmark_frame.jpg')
                image_path.write_bytes(frame)
                report['screenshot'] = image_path.name
            DESTINATION.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
            print(f"Report received: outcome={report.get('outcome')}, samples={report.get('samples')}, fps={report.get('fps')}, errors={len(report.get('errors', []))}", flush=True)
            self.respond(200)
        except (ValueError, TypeError):
            self.respond(400)


if __name__ == '__main__':
    print('Listening on http://127.0.0.1:5174/report', flush=True)
    HTTPServer(('127.0.0.1', 5174), Handler).serve_forever()
