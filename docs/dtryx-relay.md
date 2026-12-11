# 디트릭스 Mac HTTPS 중계

## 구성
Cloudflare에서 디트릭스로 나가는 연결이 실패할 때 Mac의 일반 HTTPS 요청을 사용한다. 브라우저·탭·Zyte는 사용하지 않는다. 원본 네트워크 장애를 고치는 것이 아니라 검증된 Mac 출발 경로를 이용하는 운영 구성이다.

```text
MCP / REST → Cloudflare Worker
            → Cloudflare Access + Tunnel
            → 127.0.0.1:4320 디트릭스 프로세스
            → https://api.dtryx.com (공개 조회 GET)
```

Worker 설정이 없으면 기존 직접 요청을 유지한다. 설정이 있으면 중계만 사용하며 실패 뒤 원본 재시도나 유료 폴백은 하지 않는다.

## Worker 설정
- `DTRYX_RELAY_URL`: 중계 기본 HTTPS URL. 로컬 시험만 localhost/127.0.0.1 HTTP 허용.
- `DTRYX_RELAY_TOKEN`: 디트릭스 전용 Bearer 토큰.
- `DTRYX_ACCESS_CLIENT_ID`, `DTRYX_ACCESS_CLIENT_SECRET`: Access 서비스 토큰 쌍.

Access 서비스 자격증명은 중계에만 보내고 원본 디트릭스에는 전달하지 않는다. 리다이렉트를 따라가지 않는다. `/health`의 `config.dtryxRelay`로 비밀값 없이 설정을 확인한다. GitHub 시크릿도 같은 이름으로 보관하고 Sync Worker Secrets 워크플로로 복구할 수 있다.

## Mac 실행
Node24와 프로젝트 의존성이 필요하다. 환경 파일은0600, 상태 디렉터리는0700으로 제한한다.

```sh
node --max-old-space-size=128 --env-file=/absolute/path/dtryx.env \
  --import tsx scripts/relay/dtryx-start.ts
```

`dtryx.env`에는 `DTRYX_RELAY_TOKEN`, `DTRYX_RELAY_STATE_DIR` 절대 경로를 넣는다. `DTRYX_RELAY_PORT`는 생략 시4320이다. 설정 파일의 토큰을 버전 관리에 넣지 않는다. 올리브영과 다른 상태 디렉터리를 사용한다.

현재 Mac 설치는 `~/Library/Application Support/DaisoRelay/dtryx-runtime`, `dtryx.env`, `dtryx-state`를 사용하고 `page.aka.daiso-dtryx` LaunchAgent로 관리한다. GUI 사용자 로그인 세션이 필요하다. Node 힙128MiB 제한은 전체 프로세스 RSS128MiB 보장이 아니다.

### LaunchAgent 종료 유예

`scripts/relay/install-macos.py`는 올리브영과 터널용입니다. 디트릭스 런타임을 설치하거나 갱신할 때는 `page.aka.daiso-dtryx`의 **스테이징 plist**에서 기존 `ExitTimeOut`을 정수 60초로 설정하고 검증합니다.

```sh
plutil -replace ExitTimeOut -integer 60 "$candidate_plist"
plutil -lint "$candidate_plist"
test "$(plutil -extract ExitTimeOut raw -expect integer "$candidate_plist")" = 60
```

검증한 런타임과 함께 이 plist를 등록합니다. 디스크의 plist만 고쳐도 현재 로드된 작업의 종료 유예가 바뀌지는 않습니다. 기존 런타임과 짧은 종료 유예가 적용된 첫 전환에서는 진행 중인 요청의 완료를 보장할 수 없습니다. 올리브영과 터널의 plist는 이 설정의 대상에서 제외합니다.

종료 신호를 받으면 새 요청을 막고 추적 중인 연결과 내부 작업을 최대 50초 기다립니다. 현재 관측한 Dtryx LaunchAgent의 loaded `ExitTimeOut` 60초보다 짧게 두어 미확인 상태를 기록하고 로그를 비울 시간을 남깁니다. 이 제한 시간은 Safari helper의 완료나 창 회수를 보장하지 않습니다. 제한 시간 내 작업이 끝나지 않으면 `shutdown-uncertain`으로 기록하며, launchd가 60초 뒤 프로세스를 강제 종료할 수 있습니다. 이 경우 PID 종료나 포트 폐쇄만으로 대상 Safari 창 회수를 추정하지 않습니다. macOS에 적용할 때는 plist를 등록한 뒤 loaded `launchctl print`의 종료 유예가 60초인지 확인합니다. 디스크 plist 변경만으로 loaded 설정은 바뀌지 않습니다.

대상 프로세스의 종료 이벤트가 `shutdown-drained`이면 추적한 로컬 작업이 모두 끝났습니다. 각 요청의 성공 여부는 해당 요청 결과에서 확인합니다. `shutdown-uncertain`이면 종료 코드는 1이며, 로그가 누락되거나 launchd가 프로세스를 강제 종료한 경우에도 정리가 확인되지 않은 상태로 처리합니다. 남아 있는 소유 창과 잠금은 해당 작업의 증거로 보존합니다. PID가 사라졌거나 포트가 닫혔다는 사실만으로 창 회수를 확인할 수 없습니다.

## Tunnel 경로
기존 `oy-relay.aka.page` Access 정책을 적용한 상태에서 기존 올리브영 규칙 앞에 다음 ingress를 배치한다.

```json
{"hostname":"oy-relay.aka.page","path":"^/v1/dtryx/.*$","service":"http://127.0.0.1:4320"}
```

기존4319 올리브영 ingress 및 마지막404 규칙을 유지한다. 디트릭스 프로세스는 loopback에만 바인딩한다. Access 외에 핸들러 자체도 모든 경로에서 디트릭스 Bearer 토큰을 검증한다.

## 허용 계약과 상한
- `POST /v1/dtryx/timetable`: `brandCode`, `cinemaCode`, 유효한 `playDate`(YYYYMMDD).
- `POST /v1/dtryx/play-dates`, `POST /v1/dtryx/movies`: `brandCode`, `cinemaCode`.
- `POST /v1/dtryx/cinemas`: 빈 본문(`{}`). 고정된 극장 목록 URL만 조회한다. 이 경로가 없는 이전 중계에서는 Worker가 내장 극장 목록으로 대신한다.
- `GET /v1/dtryx/health`: 인증된 상태 조회.
- 임의URL·헤더·추가필드·알 수 없는 경로는 거절한다.
- 동시4개, 대기 포함32개, 전체15초 제한. 요청 본문16KiB, 원본 응답2MiB.
- 별도 파일 원장으로 분당300회·UTC일300000회를 제한한다. 재시작해도 유지되며 원장 장애는 차단한다.
- 성공은 원본의 `RetCode=success` 및 유효한 `Recordset`을 확인한 뒤 반환한다. 실패나 미확인 좌석을 정상 데이터로 만들지 않는다.

## 점검과 복구
먼저 로컬 인증 health와 네 API를 확인한 뒤 Access를 통한 같은 요청, 운영 REST/MCP를 확인한다. 올리브영의 health·실제 조회·탭 수를 함께 확인한다. 강제 종료 후 LaunchAgent 재시작 및 사용량 원장 보존을 확인한다.

중계를 중단할 때는 Worker의 디트릭스 설정을 제거하면 직접 요청으로 돌아가지만, 원본 연결 장애가 재현될 수 있다. 토큰을 Worker/GitHub/로컬에서 함께 교체한다. 올리브영 토큰이나 상태 파일을 덮어쓰지 않는다.


## 일본 상품 상세의 외부 호출 제한

일본 공식 상품 JSON이429를 반환하면 같은 Mac 중계의 모든 일본 상품 상세 요청이 대기 시간을 공유합니다. Retry-After를 읽고, 안내가 없으면60초 대기하며 최소1초·최대24시간으로 제한합니다. 인증된 캐시 우회도 원본 제한 대기는 우회하지 않습니다. 기존 성공 응답 캐시는 기존 정책대로 유지합니다. 이 대기는 정상 품절이나 자체 일일/분당 한도를 뜻하지 않습니다. 원본 제한은HTTP429와 Retry-After로 전달하며 자체 quotaReason은 붙이지 않습니다. 그 외 원본 실패는 기존502를 유지하고 x-relay-upstream-status도 제공합니다. Worker 공개 진단에서도 원본429와 대기 시간을 유지합니다. 이 처리는 원본429를 없애거나 검사를 성공으로 바꾸지 않고 중복 원본 호출을 줄이는 조치입니다.
