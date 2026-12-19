# 올리브영 Safari 중계의 창 소유권과 복구 절차

> [!IMPORTANT]
> 공개 원격 MCP와 웹 조회는 2026-12-13에 종료했습니다. 아래 내용은 기존 중계 유지보수용입니다. 로컬 CLI와 stdio MCP 설치에는 이 중계가 필요하지 않습니다.
>
> 이 중계는 Python 도우미의 `OWNED_STOP_PROTOCOL=2`와 `OPENING_CLEANUP_VERSION>=2`를 요구합니다. JavaScript 도우미만 설치된 환경에서는 준비 단계에서 중단합니다. 호환 도우미와의 연결 및 설치·복원 절차를 검증하기 전에는 운영 파일을 교체하지 마세요.

`OY_RELAY_TRANSPORT=safari`는 Safari의 동일 출처 fetch를 기존 중계 큐·캐시·호출 한도 안에서 실행합니다. 공개 API·MCP·CLI·Tunnel·인증·누적 한도 원장은 바꾸지 않습니다. 기본값은 기존 browser 전송이며 다른 설치를 자동 전환하지 않습니다.

## 승인된 운영 복구

2026-11-16 사용자 지시: DAISO MCP 전체 기능의 정상 운영과 장애 복구를 최우선으로 합니다. 올리브영을 포함한 중계 복구에 필요한 Safari 정상 종료·재시작과 중계 재기동은 이미 승인됐으므로 같은 승인을 다시 묻거나 승인 대기로 복구를 중단하지 않습니다. 정상 종료부터 시도하고, 실패 시 원인을 확인해 필요한 대상만 제한적으로 복구합니다. 인증 자료·누적 원장과 사용자 데이터는 보존하고 실제 캐시 우회 조회 및 CLI·MCP 결과로 복구를 판단합니다. 실제 비밀번호·2단계 인증 입력이 필요한 경우에만 즉시 사용자에게 알립니다. 이 승인은 DAISO MCP 복구에 한정하며 다른 프로젝트에 확대하지 않습니다.

## 실행 조건

로그인하고 잠금 해제된 macOS 사용자 세션과 설치된 `~/.codex/skills/safari-minimized/scripts/safari.py`, Safari Automation 권한 및 JavaScript from Apple Events 허용이 필요합니다. 화면 캡처·Safari 확장·별도 MCP 서버는 필요하지 않습니다. LaunchAgent 실행에서도 실제 조회로 권한을 확인해야 합니다. 터미널 성공만으로 LaunchAgent 성공을 보장하지 않습니다.

요청마다 개별 Safari 창 잠금을 얻어 고정 PID·창 ID의 최소화 창 하나를 만들고, 고정 올리브영 원점에서만 조회한 뒤 정리합니다. 일반 요청은 사용자 창을 채택하거나 공유 Safari 프로세스를 종료하지 않습니다. 장애 복구를 위한 재시작은 위 승인 범위를 따릅니다. 수동 작업과 다른 중계의 창은 독립적으로 동작하며, 창 생성만 짧게 직렬화합니다. 작업 창은 전체 12개까지 허용합니다. 창이나 잠금의 소유권을 확인할 수 없으면 해당 기록을 보존합니다.

2026-12-15부터 이 Mac의 Safari 작업에는 공용 예약 장부와 외부 예약 확인을 사용하지 않으며 CPU 사용률이나 여유 메모리로 시작을 제한하지 않습니다. 아래 슬롯은 기존 Python 중계에서 소유권을 검증하는 기록입니다. 공용 예약 장부를 다시 사용하거나 기록 검증을 생략하는 방식으로 중계를 활성화하지 마세요.

원본 fetch의 15초 제한과 2MiB 응답 상한은 기존 실행부를 재사용합니다. Node는 Python helper가 창 준비·이동·회수를 포함해 30초 안에 끝나지 않으면 SIGTERM을 보내도록 설정하고, 종료 callback이 오지 않으면 45초에 해당 `ChildProcess`에만 SIGKILL을 요청합니다. 이 종료 요청은 직계 child에만 보내며 자손 프로세스가 끝났는지, Safari 창이나 잠금이 회수됐는지는 확인하지 않습니다. helper callback이 오지 않으면 `close()`도 계속 기다릴 수 있고, 최후 강제 종료 뒤 창·잠금이 남을 수 있습니다. `safari-session-<PID>.json`이나 잠금이 남아 있으면 자동 삭제하지 말고 소유 PID·창 ID와 정리 가능 여부를 확인합니다. 이 상한은 모든 대기 시간을 포함한 공개 응답 시간 보장이 아닙니다.

## Safari 재시작 뒤 남은 세션 기록

Safari PID가 기록과 달라졌고 요청 프로세스도 종료된 경우에는 이전 창을 다시 조작할 수 없습니다. 중계 helper는 이 두 조건을 확인한 소유 세션 기록만 `retired-safari-sessions/`에 원문 그대로 보관하고 시작을 재개합니다. 기록은 현재 사용자 소유의0600 일반 JSON 파일이어야 하며 창 ID·Safari PID가 있어야 합니다. 보관 폴더는0700, 파일은0600이고 감사용으로만 사용합니다. 보관본을 실행 세션으로 재사용하지 않습니다.

보관본을 먼저 완성하고, 그 기록을 가리키는 자신의 옛 잠금만 해제한 뒤 현재 세션 목록에서 제외합니다. 이 과정은 프로세스 잠금으로 직렬화하고 반복 실행해도 같은 보관본을 사용합니다. 다른 작업의 잠금은 유지하며, 개별 창 세션은 자신의 슬롯과 잠금만 반환합니다. 새 창 생성이나 기존 창 닫기는 하지 않습니다.

회수 전에 global 및 해당 세션 잠금을 no-follow·비차단 방식으로 검사해 소유자·권한·크기·절대 경로가 불명확하면 기록과 잠금을 보존하고 실패합니다. own lock은 helper가 해제에 쓰는 절대 경로 문자열과 정확히 일치해야 하며, `lock_scope=window` 기록에 own lock이 없으면 슬롯 소유를 확인할 수 없어 회수를 보류합니다. `.opening.json`도 exact own lock 또는 해당 세션을 가리키는 exact global lock이 있어야 nonce 정리합니다. global lock만 근거인 legacy opening은 보관 뒤에도 nonce 정리 직전까지 해당 global lock을 확인합니다. 일부 생성 중일 수 있는 빈 잠금도 이번 회수에서는 실패하지만, 영구 손상으로 단정하지 않습니다. 보관 뒤 nonce 처리·잠금 해제·기록 제거 전에도 잠금을 다시 확인하며, 무관한 유효 global foreign lock의 교체나 부재는 허용하고 해제하지 않습니다. 이는 정적 잠금 검사이며 완전한 원자적 회수 보장은 아닙니다. 기존 `helper.release`의 재읽기·검사 뒤 교체 경쟁과 일반 stop 경로는 그대로 남아 있습니다.

일반 세션은 요청 프로세스가 살아 있거나 기록이 불명확하면 자동 보관하지 않습니다. Safari PID가 같아도 종료된 소유 요청의 저장 창 ID가 실제 창 목록에 없고, 목록 조회 전후 Safari PID가 같은 경우에는 보관 후 자기 잠금·슬롯만 반환합니다. 이 확인은 창 ID 목록을 읽기만 하며 어떤 창도 닫지 않습니다. 저장 창 ID가 남아 있거나 목록 확인이 실패하면 기록을 보존합니다. 다만 소유 요청이 종료된 `.opening.json`은 유효한 `about:blank#safari-owned-<32자리 hex>` 식별자를 검사합니다. 현재 Safari PID가 같으면 모든 탭에서 식별자를 검사하는 `OPENING_CLEANUP_VERSION=2` 이상 정본 스킬의 nonce 전용 정리 명령으로 정확히 일치하는 단일 빈 시작 창을 실제 닫았을 때만 자신의 시작 기록·잠금·슬롯을 반환합니다. 식별자가 없는 경우 이미 닫힌 창과 사용자가 이동한 창을 구분할 수 없으므로 기록과 슬롯을 보존합니다. 일치 창이 여러 개이거나 탭/내용이 바뀌면 상태를 보존하고 실패합니다. Safari가 재시작됐으면 옛 창을 조작하지 않고 기록만 보관합니다. 보관본 완성 및 fsync 후에만 정리하며, 정리 실패 시 재시도할 기록을 유지합니다. 파일 없는 lock-only 상태, 잘못된 권한·심볼릭 링크도 기존처럼 실패 및 소유권 미확인 상태로 보존합니다. DAISO MCP 복구에 필요한 공유 Safari 재시작은 위 사용자 승인에 따라 진행하며 재승인을 요구하지 않습니다.

과거 기록의 소유권이나 회수를 확인하지 못한 경우 그 기록과 관련된 창·잠금·슬롯에 영향을 주는 조작만 보류합니다. 현재 창 수을 확인하고 다른 작업과 미저장 내용을 보호하면서, 새 전용 창을 사용하는 독립 진단과 이미 승인된 복구는 계속합니다. 과거 기록을 새 세션으로 재사용하지 않으며 회수 실패를 중계 준비 완료로 표시하지 않습니다. 보호 조건이 충족되면 Safari 재시작을 다시 승인받지 않고 진행합니다.

## 전환과 복원

OY runtime 경로를 저장소나 Dtryx runtime 이름으로 추정하지 않습니다. 먼저 현재 사용자 OY LaunchAgent plist의 `WorkingDirectory`를 읽고, 그 값과 `ProgramArguments`가 같은 runtime의 `scripts/relay/start.ts`를 가리키는지 확인합니다. 아래 preflight는 label, `ProgramArguments`, `WorkingDirectory`를 서로 대조합니다. 현재 운영 argv의 엄격한 허용 형식은 Node, `--max-old-space-size=256`, 절대 경로를 가진 `--env-file=...`, `--import tsx`, runtime 아래의 `scripts/relay/start.ts` 순서이며 `Program` override와 추가·순서 변경 인수는 거절합니다. 다른 OY argv 형식은 유효하다고 가정하지 않습니다. Node 실행 경로는 심볼릭 링크일 수 있어 실제 경로 해석이나 링크 거절을 하지 않습니다. 대상 `oliveyoung-safari.py`·`oliveyoung-http.py`·`safari-lifecycle.ts`·`safari-stop-ownership.py`와 시작 스크립트는 no-follow 방식으로 확인합니다. `plan`은 신규 `safari-stop-ownership.py`가 실제로 없을 때만 그 부재를 허용하며, 기존 대상의 부재나 symlink·FIFO는 거절합니다. `exact`은 네 파일이 지정한 소스와 바이트 단위로 같은지 확인합니다. 출력은 고정 결과만 허용하며 plist 원문, 경로, 환경 변수 값은 출력하지 않습니다. 어느 단계든 거절하면 복사·재기동을 진행하지 않습니다.

```sh
OY_PLIST="$HOME/Library/LaunchAgents/page.aka.daiso-oliveyoung.plist"
OY_SOURCE_ROOT="$PWD"
OY_RUNTIME=$(/usr/libexec/PlistBuddy -c 'Print :WorkingDirectory' "$OY_PLIST" 2>/dev/null) || {
  echo 'OY runtime preflight rejected'
  exit 1
}
python3 scripts/relay/verify-oliveyoung-runtime.py plan \
  "$OY_PLIST" "$OY_RUNTIME" "$OY_SOURCE_ROOT" || exit 1
```

이 검사는 디스크의 plist만 읽습니다. launchd가 이미 적재한 설정을 조회하거나 파일을 잠그지 않으므로, 실행 중인 배포와 동시에 사용하지 않습니다. plist, runtime 경로, checkout은 신뢰할 수 있는 안정된 경로여야 합니다. preflight와 교체 사이에 다른 배포나 plist 변경을 하지 않습니다. 파일의 device/inode/size가 유지돼도 동시 쓰기가 없었다는 증거는 아닙니다. 서비스 중지 뒤 혼자 변경을 수행하고 exact 검사를 재등록 직전에 다시 실행합니다.

교체가 필요하면 먼저 OY 중계가 유휴 상태인지 확인하고 해당 LaunchAgent에 정상 종료를 요청합니다. 기존 프로세스가 끝나고 포트가 닫히기 전에는 파일을 바꾸지 않습니다. 네 대상 각각의 기존 존재 여부·권한·해시를 기록하고, 존재한 원본은 비공개 백업에 `scripts/relay/` 아래 동일한 상대 경로로 보관합니다. 기존에 없던 파일의 복원 상태까지 검증하는 절차가 준비되지 않았다면 전환하지 않습니다. 첫 파일을 교체하기 직전에 `plan`을 다시 실행합니다. preflight에서 확인한 `$OY_RUNTIME/scripts/relay/`에 새 파일을 같은 파일시스템의 임시 파일로 준비하고 각 파일을 원자 교체합니다. 환경 파일, 인증 토큰, quota 원장과 상태 디렉터리는 복사·교체하지 않습니다. 어느 파일이든 교체가 실패하면 LaunchAgent를 중지한 채로 유지하고 기존 원본과 부재 상태를 확인합니다. 원래 없던 파일도 소유권과 현재 내용이 불명확하면 삭제하지 않습니다. 모든 대상의 복원이 확인되기 전에는 재등록하지 않습니다. 재등록 전에는 source root를 checkout으로 둔 `exact` 검사도 통과해야 합니다.

```sh
python3 scripts/relay/verify-oliveyoung-runtime.py exact \
  "$OY_PLIST" "$OY_RUNTIME" "$OY_SOURCE_ROOT" || exit 1
```

원래 신규 파일이 없었다는 기록이 신뢰할 수 있는 백업 과정에서 준비된 경우에만 `rollback-absent`는 복원 뒤 기존 세 파일의 바이트 일치와 신규 파일의 현재 부재를 읽기 전용으로 확인합니다. 이 검사는 백업의 `scripts/relay/.safari-stop-ownership.absent`가 소유 0600 일반 파일이고 내용이 `absent`와 개행 한 문자일 것을 요구합니다. 기존 세 파일의 이전 소유자와 권한이 복원됐는지는 검사하지 않으므로 별도로 확인합니다. 이 기록 자체는 교체 전에 파일이 실제로 없었다는 증거를 만들거나 파일을 삭제하지 않습니다. 원래 부재를 확인·기록하고 설치한 파일의 소유권을 안전하게 판별하는 백업·복원 절차가 준비되지 않았다면 이 검사를 전환 허가로 사용하지 않습니다.

새 중계는 호환되는 공유 Safari helper를 요구합니다. 다른 Safari 작업의 창·잠금·슬롯 또는 이전 helper 프로세스의 진행 상태가 불명확하면 공유 helper를 교체하지 않습니다. 공유 helper와 skill 문서의 백업·반영·복원 및 OY와 Seven runtime의 버전 호환성을 별도로 확인합니다. 위 OY preflight는 공유 helper나 Seven runtime을 검증하지 않습니다.

이 중계의 소유 창 종료 계약은 `OWNED_STOP_PROTOCOL=2`인 helper를 요구합니다. 구형 계약은 창이 종료 전에 사라진 경우를 성공으로 보고할 수 있으므로 함수가 모두 있어도 준비 전에 거절합니다. 구형 중계도 버전 2 helper를 거절하므로 함께 검증한 묶음으로 전환해야 합니다. helper 연결 회귀는 격리 후보 경로를 `DAISO_SAFARI_HELPER_CANDIDATE`로 지정해야 하며, 값 없이 이 테스트를 실행하면 실패합니다. Validate·Coverage의 전체 Vitest는 후보가 없을 때 실패하는지만 확인하고 실제 helper 연결 회귀는 실행하지 않습니다. 별도의 Native helper job도 이 검사를 실행하지 않습니다. 이 검사들을 연결 회귀 통과로 간주하지 않습니다. 실제 Safari의 AppleScript 응답과 운영 전환을 이 모의 검사만으로 검증한 것으로 보지 않습니다.

이어서 기존 OY LaunchAgent를 정상적으로 다시 등록하고 `ready`, `pages=0`, `recoveryRequired=false`, `retryAt=0`을 확인합니다. 실패하면 LaunchAgent를 다시 중지하고 확인된 원본과 기존 부재 상태를 복원합니다. plist/runtime 연결이 모호하거나 파일 대조가 실패하면 다른 runtime으로 추정해 계속하지 않습니다. Preflight 성공은 검사 시점의 경로·파일 대응만 증명하며, 검사 직후 변경 경쟁이나 launchd에 이미 적재된 설정을 잠그거나 증명하지 않습니다. 이 상태 확인은 작동 준비를 확인할 뿐 실제 상품·재고 정상까지 증명하지 않습니다. 정상 기능 검증은 검사 절의 순차적인 실제 조회 절차로 별도 수행합니다.

일반적인 설치 전환에서는 검증한 코드를 runtime에 반영한 뒤 환경 파일의 전송 모드를 바꿉니다. 토큰과 quota 파일은 보존합니다. 기존 OY LaunchAgent 정상 중지와 소유 Chrome 회수 확인 후 Safari 모드로 시작합니다. OY Chrome 숨김 도우미는 별도 중지해야 하며 Tunnel과 다른 서비스 중계는 유지합니다.

실패 시 OY LaunchAgent를 중지하고 소유 Safari 창 회수와 세션 상태를 확인한 뒤 Safari 전송으로 복구합니다. 이 Mac에서는 Chrome 전송이나 숨김 도우미를 자동 복원하지 않습니다. 소유권이 불명확한 창을 개별 회수하지 않습니다. Safari 자체 장애라면 위 승인 범위에서 정상 종료·재시작 후 중계를 복구합니다. 공유 Safari를 재시작할 때 현재 진행 중인 다른 작업과 미저장 내용을 보호하며, 과거 창의 회수 불명만으로 독립 진단을 중단하지 않습니다. 실제 캐시 우회 상품·매장·재고·오특과 CLI/MCP 검증 전에는 운영 전환 완료로 기록하지 않습니다.

## 검사

인증된 Health 진단의 `timeoutMs`는 기본 7초, 최대 60초입니다. 콜드 재고 조회를 진단할 때 요청한 60초가 내부에서 20초로 잘리지 않도록 전달합니다. 이는 진단의 응답 대기 상한이며, 원본 fetch 15초·본문 2MiB·9초 초과 느림 판정·실제 재고 수량 검증을 완화하지 않습니다. 정기 Health 워크플로의 기존 20초 제한도 유지합니다.

```sh
python3 tests/relay/test_oliveyoung_safari.py
npm test -- tests/relay/safari-lifecycle.test.ts tests/relay/transport-lifecycle.test.ts
npm run test:coverage
```

모든 검사는 순차 실행하며 전체 검사·self-hosted CI와 실제 원본 브라우저 검증을 겹치지 않습니다. 최종 운영 검증 기록은 로컬 PROJECT.md에 남깁니다.

## 편의점 중계의 세븐일레븐 예외 복구

`SEVEN_RELAY_TRANSPORT=safari`는 기존의 일반 HTTP 조회를 유지하며 403일 때만 Safari에서 동일한 공개 조회를 한 번 실행합니다. `SEVEN_BROWSER_EXECUTABLE`의 Chrome 준비 경로 대신 선택하며, 개인 쿠키를 읽거나 외부로 복사하지 않습니다. 추가 조회는 기존 quota를 차감합니다. 원본 상태와 Retry-After를 보존하고, 실패 대기 60초·취소·대기열 재확인·2MiB 상한을 적용합니다. 잘못된 결과나 fetch 실패를 빈 HTTP200으로 만들지 않습니다. 올리브영과 별도의 요청 창·잠금을 사용하며 전체 작업 창 12개 한도를 지킵니다.

이 Mac은 운영 Node v24.15.0에 대한 Safari 자동화 권한을 별도로 승인받았습니다. ChatGPT에서 성공해도 다른 Node 실행 파일의 LaunchAgent 권한은 동일하지 않습니다. macOS 시스템 확인창은 사용자가 직접 승인해야 할 수 있습니다. 코드만으로 TCC 권한을 우회하거나 초기화하지 않습니다.

## 일시적인 helper 실패 뒤 준비 상태 재확인

실행 중 helper 오류가 나면 실패·소유권 미확인 상태를 유지하고60초 뒤 `--check`를 한 번만 실행합니다. 이 검사는 원본 API를 호출하거나 새 작업 창을 만들지 않습니다. 소유 기록이 안전하게 회수됐고 권한 확인까지 통과한 경우만 ready로 돌아갑니다. 확인 실패는 failed로 유지하며 같은 실패에서 무한 재시도하지 않습니다. 수동 시작이나 정상 종료는 예약을 취소합니다. Safari는 `recoveryManaged: true`를 반환하여 기존 범용 watchdog이 이 단발 정책을 앞당기거나 반복하지 않도록 합니다. 다른 전송의 watchdog 정책은 유지합니다. private health의 `retryAt`은 예정 시각이며,0은 예약 없음입니다. 실제 재고 정상 여부는 이후 fresh 조회로 별도 확인합니다.
