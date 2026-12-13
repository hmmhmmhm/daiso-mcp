import base64
import getpass
import json
import math
import os
import re
import subprocess
import sys
import time
import warnings
import urllib.parse
from pathlib import Path

ROOT = Path.cwd()
if (os.name != "posix" or ROOT.stat().st_uid != os.getuid()
        or ROOT.stat().st_mode & 0o077):
    print("현재 사용자만 접근할 수 있는 비공개 작업 폴더가 필요합니다.", file=sys.stderr)
    raise SystemExit(1)


def valid_token(value):
    if not re.fullmatch(r"[\w-]+\.[\w-]+\.[\w-]+", value):
        raise ValueError()
    encoded = value.split(".")[1]
    claims = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
    expiry = claims.get("exp")
    if (not isinstance(expiry, (int, float)) or not math.isfinite(expiry)
            or expiry <= time.time() + 60):
        raise ValueError()
    return value


try:
    if sys.argv[1:] == ["--manual"]:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            raw_url = getpass.getpass("GS 반환 주소 (숨김 입력): ")
    elif not sys.argv[1:]:
        result = subprocess.run(
            ["agent-browser", "--session", "gs25-native-auth", "get", "url"],
            capture_output=True, text=True, timeout=15, check=True,
        )
        raw_url = result.stdout.strip()
    else:
        raise ValueError()
    url = urllib.parse.urlsplit(raw_url)
    if (url.scheme != "https" or url.netloc != "b2c-bff.woodongs.com"
            or url.path != "/api/bff/v4/grmHub/authReturn"):
        raise ValueError()
    query = urllib.parse.parse_qs(url.query)

    def one(name):
        values = query.get(name, [])
        if len(values) != 1 or not values[0]:
            raise ValueError()
        return values[0]

    if one("result") != "Y" or one("resultCode") != "0000":
        raise ValueError()
    access = valid_token(one("token").removeprefix("Bearer "))
    refresh = valid_token(one("refresh").removeprefix("Bearer "))
    device = json.loads((ROOT / "ticket.private.json").read_text())["deviceId"]
    if not isinstance(device, str) or not re.fullmatch(r"[\w-]{1,100}", device):
        raise ValueError()
    fd = os.open(ROOT / "session.private.json",
                 os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "w") as file:
        json.dump({"accessToken": access, "refreshToken": refresh,
                   "deviceId": device}, file)
    print(json.dumps({"authenticated": True, "sessionSaved": True}))
except Exception:
    # 예외 메시지에 URL/token이 포함될 수 있어 출력하지 않는다.
    print(json.dumps({"authenticated": False, "sessionSaved": False}))
    raise SystemExit(1)
