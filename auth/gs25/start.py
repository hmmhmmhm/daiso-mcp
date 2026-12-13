import json
import os
import secrets
import sys
import threading
import urllib.parse
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ROOT = Path.cwd()
if (os.name != "posix" or ROOT.stat().st_uid != os.getuid()
        or ROOT.stat().st_mode & 0o077):
    print("현재 사용자만 접근할 수 있는 비공개 작업 폴더가 필요합니다.", file=sys.stderr)
    raise SystemExit(1)
BASE = "https://b2c-bff.woodongs.com"
DEVICE = str(uuid.uuid4())
START_PATH = "/start/" + secrets.token_urlsafe(32)
HEADERS = {
    "Accept": "application/json",
    "Content-Type": "application/json",
    "User-Agent": "woodongs-app/5.3.61 (Android; 14; sdk_gphone64_arm64)",
    "request_id": str(uuid.uuid4()),
    "appinfo_device_id": DEVICE,
    "appinfo_model_name": "sdk_gphone64_arm64",
    "appinfo_os_version": "14",
    "appinfo_app_version": "5.3.61",
    "appinfo_app_build_number": "2132",
    "appinfo_os_type": "android",
    "grm-sysCdDtl": "2011",
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # 티켓과 요청 URL을 로그에 남기지 않는다.

    def do_GET(self):
        expected = f"127.0.0.1:{self.server.server_port}"
        if self.path != START_PATH or self.headers.get("Host") != expected:
            self.send_error(404)
            return
        try:
            # 먼저 기록을 예약해 실패나 재로드 뒤에도 같은 작업이 재전송되지 않게 한다.
            fd = os.open(ROOT / "ticket.private.json",
                         os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            with os.fdopen(fd, "w") as file:
                json.dump({"deviceId": DEVICE}, file)
            request = urllib.request.Request(
                BASE + "/api/bff/v4/grmHub/authTicket",
                data=b"{}", headers=HEADERS,
            )
            with urllib.request.urlopen(request, timeout=15) as response:
                raw = response.read(131073)
                if response.status != 200 or len(raw) > 131072:
                    raise ValueError()
                value = json.loads(raw)
            if value.get("resultCode") != "0000" or not value.get("ticket"):
                raise ValueError()
            target = "https://ex-hubpage.grm.gsretail.com/bizmgt/signin/bridge?"
            target += urllib.parse.urlencode({
                "grmSysCdDtl": "2011", "page": "NAVER",
                "return": BASE + "/api/bff/v4/grmHub/authReturn",
                "ticket": value["ticket"],
            })
            self.send_response(302)
            self.send_header("Location", target)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            print(json.dumps({"ticketIssued": True}), flush=True)
        except Exception:
            self.send_error(502, "Start failed; use a new private directory")


server = HTTPServer(("127.0.0.1", 0), Handler)
print(json.dumps({"url": f"http://127.0.0.1:{server.server_port}{START_PATH}"}), flush=True)
timer = threading.Timer(600, server.shutdown)
timer.daemon = True
timer.start()
try:
    server.serve_forever()
finally:
    timer.cancel()
    server.server_close()
