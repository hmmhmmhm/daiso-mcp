# DAISO MCP

> [!IMPORTANT]
> **공개 원격 MCP 서비스 운영 종료**
>
> `https://mcp.aka.page`의 공개 서비스 운영을 종료하여 기존 URL로 연결할 수 없습니다.
> 계속 사용하려면 [로컬 CLI 또는 MCP로 전환하세요](docs/local-cli-migration.md).
>
> 로컬 실행은 `daiso` 2.0.0부터 지원합니다. `npm view daiso version`으로 최신 버전을 확인하세요. 2.x가 표시되면 `npm install -g daiso@2`로 설치하고 `daiso health`로 확인하세요. 1.x가 표시되면 [GitHub의 `main` 브랜치에서 직접 빌드하세요](#로컬에서-시작하기).

![공개 서버에서 로컬 CLI와 MCP로 전환하는 두 햄스터의 그림](./assets/public-mcp-retirement.png)

<div align="center">

내 컴퓨터에서 다이소·편의점 재고, 영화 시간표, 주변 주유소 가격을 조회하세요.

**[로컬 CLI·MCP 시작](docs/local-cli-migration.md)** · [사용 예시](#이렇게-물어보세요) · [이용 제한](#이용-안내) · [기존 원격 MCP 안내](#원격-mcp로-바로-시작하기)

<img src="./assets/daiso-mcp-services.png" alt="햄스터와 함께 둘러보는 DAISO MCP 지원 서비스: 한국·일본 다이소, 올리브영, GS25, CU, 세븐일레븐, 이마트24, CGV, 메가박스, 롯데시네마, 디트릭스, 네이버 장소 검색, 오피넷" width="100%">

</div>

## 로컬에서 시작하기

Node.js 22 이상을 설치한 뒤 터미널에서 다음 명령을 실행하세요.

```bash
git clone https://github.com/hmmhmmhm/daiso-mcp.git
cd daiso-mcp
npm ci
npm run build
node dist/bin.js products 수납박스 --json
node dist/bin.js stores 강남역 --limit 5 --json
node dist/bin.js inventory 1034604 --keyword 강남역 --json
```

재고를 조회할 때는 예시의 `1034604`를 상품 검색 결과에서 선택한 ID로 바꾸세요.

Zyte를 사용하려면 `node dist/bin.js setup`에서 키를 입력하고 연결을 확인하세요. npm으로 설치했다면 `daiso setup`을 사용하세요. Zyte 사용은 선택 사항입니다. 키를 설정하면 다이소 상품 검색과 상품 정보를 함께 확인하는 재고·가격 조회에 비용이 발생할 수 있습니다. 키 없이도 직접 조회를 시작할 수 있습니다.

2.3.0부터 `daiso`를 실행하고 **5번**을 선택하면 인증 상태를 확인하고 설정을 바꿀 수 있습니다. 원본에 요청을 보내지 않고 상태만 보려면 `daiso setup status`를 사용하세요. 서비스별 키 발급 안내와 설정 복원 방법은 [로컬 복구 절차](docs/local-recovery.md)에 정리했습니다.

2.4.0부터 `daiso oliveyoung-products 선크림`과 `daiso oliveyoung-today-deals`로 상품과 오특을 조회할 수 있습니다. CU와 세븐일레븐은 일부 매장을 공식 웹에서 확인할 수 있습니다. 매장 정보가 나와도 재고가 미확인일 수 있으니 [서비스별 확인 방법](docs/local-recovery.md#2-같은-입력으로-cli와-mcp-비교)을 참고하세요.

**2.4.2부터** `daiso seveneleven-stores 강남 --source website`로 공식 점포찾기를 직접 조회합니다. `--source zyte`를 선택하면 매장명이나 지역명을 Zyte에 한 번 전송하고 비용이 발생할 수 있습니다. 좌표를 함께 입력하면 기기에서 가까운 지점을 추립니다. [점포찾기와 비용 안내](docs/local-recovery.md#세븐일레븐-매장-확인)를 확인하세요.

재고를 확인하기 어려우면 `daiso cu-inventory 커피 --inquiry --category 음료 --storeKeyword 강남역`처럼 [상품과 문의할 지점을 따로 검색](docs/local-recovery.md#재고를-확인할-수-없을-때-상품과-지점-찾기)할 수 있습니다. 편의점 4사와 올리브영에서 사용할 수 있으며 지점별 취급 여부와 수량은 확인하지 않습니다. 올리브영은 [서울시 매장 후보와 Safari의 오특 상품](docs/local-recovery.md#서울시-자료와-오특에서-찾기)으로 범위가 제한됩니다.

추가 인증 없이 서울의 음식점은 `daiso places 강남역 --category cafe --source seoul`로, 시도별 유가는 `daiso opinet-lowest --region 서울`로 확인할 수 있습니다. [공개 자료의 범위와 사용 예시](docs/local-recovery.md#공개-자료로-조회하기)를 확인하세요.

AI 앱에서 사용하려면 기존 원격 URL 대신 `node dist/bin.js mcp --stdio`를 실행하도록 [로컬 MCP를 설정하세요](docs/local-cli-migration.md#로컬-mcp-연결).

로컬에서도 인터넷 연결이 필요합니다. 각 서비스에 직접 접속하므로 접근 제한에 따라 올리브영 상품이나 CU·세븐일레븐 재고를 조회하지 못할 수 있습니다. GS25 재고는 별도 인증이 필요하며 세션은 자동으로 갱신되지 않습니다.

<div align="center">

<h3>지원 서비스</h3>

<table>
  <thead>
    <tr>
      <th>분류</th>
      <th>서비스</th>
      <th>주요 기능</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>생활용품·뷰티</td>
      <td>다이소, 올리브영</td>
      <td>상품·매장·재고, 올리브영 오늘의 특가</td>
    </tr>
    <tr>
      <td>편의점</td>
      <td>GS25, CU, 세븐일레븐, 이마트24</td>
      <td>상품·매장·재고</td>
    </tr>
    <tr>
      <td>일본</td>
      <td>일본 다이소</td>
      <td>온라인 상품·엔화 가격·매장 (매장 재고 미지원)</td>
    </tr>
    <tr>
      <td>영화관</td>
      <td>CGV, 메가박스, 롯데시네마, 디트릭스</td>
      <td>시간표·잔여 좌석</td>
    </tr>
    <tr>
      <td>주변 정보</td>
      <td>네이버 지역 검색, 서울시 음식점 인허가 자료, 오피넷</td>
      <td>주변 장소·주유소 가격</td>
    </tr>
  </tbody>
</table>

<br>

[![MCP Toplist](https://mcptoplist.com/badge/glama%2Fhmmhmmhm%2Fdaiso-mcp.svg)](https://mcptoplist.com/server/glama%2Fhmmhmmhm%2Fdaiso-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020.svg)](https://workers.cloudflare.com/)
[![MCP](https://img.shields.io/badge/MCP-Protocol-8B5CF6.svg)](https://modelcontextprotocol.io/)
[![Uses ALIGNS.md](https://raw.githubusercontent.com/hmmhmmhm/aligns.md/main/assets/badges/uses-aligns.svg)](https://github.com/hmmhmmhm/aligns.md)
[![Code Coverage](https://img.shields.io/badge/Code%20Coverage-100%25-brightgreen.svg)](https://github.com/hmmhmmhm/daiso-mcp/actions/workflows/coverage.yml)
[![Coverage](https://github.com/hmmhmmhm/daiso-mcp/actions/workflows/coverage.yml/badge.svg?branch=main)](https://github.com/hmmhmmhm/daiso-mcp/actions/workflows/coverage.yml)
[![Better Stack Badge](https://uptime.betterstack.com/status-badges/v2/monitor/2mmhx.svg)](https://aka-page.betteruptime.com/)

**[기존 공개 서버 상태 보기](https://aka-page.betteruptime.com/)** · 로컬 원본 조회의 정상 여부를 나타내지는 않습니다.

<!-- WORKERS_INVOCATIONS_CHART:START -->
<h3>Cloudflare 요청 수 (2026-11-15 ~ 2026-12-14, 30일)</h3>

<img src="./assets/analytics/workers-invocations.png?v=2026-12-15T12:01:59.149Z" alt="Cloudflare 요청 수 그래프 (2026-11-15 ~ 2026-12-14)" width="100%">

<sub>기준 워커: <code>daiso-mcp</code> · 마지막 갱신: 2026-12-15 21:01 KST</sub>
<br><sub>집계: Worker 실행 + 루트 GET 리디렉션 요청 · 사용자 수와 다릅니다.</sub>

</div>

<div align="center">

<!-- WORKERS_INVOCATIONS_CHART:END -->

</div>

<br>

---

<a id="원격-mcp로-바로-시작하기"></a>

## 기존 원격 MCP 연결 정보

공개 서버 운영이 종료되어 아래 URL로 연결할 수 없습니다. [로컬 MCP 설정](docs/local-cli-migration.md#로컬-mcp-연결)을 참고하세요.

<details>
<summary>기존 원격 연결 방법 보기</summary>

아래는 종료된 서비스의 연결 정보입니다.

| 연결 항목 | 값                       |
| :-------- | :----------------------- |
| 서버 URL  | `https://mcp.aka.page`   |
| 전송 방식 | Streamable HTTP (`http`) |
| 인증      | 없음                     |

1. AI 앱의 **원격 MCP 서버 추가** 화면을 엽니다.
2. 서버 URL을 입력하고, 전송 방식을 묻는 경우 **HTTP / Streamable HTTP**를 선택합니다.
3. 도구를 활성화하고 `다이소 MCP로 수납박스 검색해줘`라고 요청합니다.

[앱별 연결 방법](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/client-guide.md#원격-mcp-연결) · [WebFetch로 첫 조회](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/service-reference.md?guide=2026-11-02.4#설치-없이-첫-조회)

</details>

<p align="center">
  <img src="./assets/readme-banners/connect.webp" alt="스마트폰과 노트북을 클라우드로 연결하는 두 햄스터" width="100%">
</p>

<a id="codex-skill"></a>

## CLI와 Skill

[로컬 빌드](#로컬에서-시작하기) 후 `node dist/bin.js codex` 또는 `node dist/bin.js claude`를 실행하면 Codex 또는 Claude Code에 로컬 MCP를 등록하는 명령을 확인할 수 있습니다. 에이전트가 CLI를 직접 사용할 때는 [로컬 CLI 스킬](skills/daiso-cli/SKILL.md)을 참고하세요.

<p align="center">
  <img src="./assets/readme-banners/cli-skill.webp" alt="터미널과 작업 카드를 이용해 조회하는 햄스터" width="100%">
</p>

<a id="mcp-연결을-사용할-수-없는-환경"></a>

## 웹으로 조회하기

기존 공개 서버의 웹 조회도 종료되었습니다. [로컬 CLI와 MCP 사용 안내](docs/local-cli-migration.md)를 참고하세요.

<p align="center">
  <img src="./assets/readme-banners/web.webp" alt="브라우저 검색 결과에서 매장을 찾아가는 햄스터" width="100%">
</p>

<a id="더-해볼-수-있는-조회"></a>

## 이렇게 물어보세요

```text
다이소 수납박스 찾아줘
강남역 근처 GS25 오감자 재고 알려줘
주변에서 휘발유가 가장 저렴한 주유소 찾아줘
오늘 강남 CGV 시간표 알려줘
```

`콜라 어디가 싼지 비교해줘`처럼 판매처별 가격 후보도 비교할 수 있습니다.
재고 조회는 상품을 검색해 정확한 상품을 선택한 뒤 진행합니다.

<p align="center">
  <img src="./assets/readme-banners/examples.webp" alt="생활용품과 간식, 영화 정보를 찾아 동네를 둘러보는 햄스터" width="100%">
</p>

<a id="응답과-이용-제한"></a>

## 이용 안내

- 재고와 잔여 좌석은 조회 후 달라질 수 있습니다. 미확인 결과는 품절이나 재고 0과 구분합니다.
- 일본 다이소는 온라인 상품·가격·매장 검색을 지원하며, **일본 매장 재고는 미지원**입니다.
- [인증 및 API 키 설정](docs/local-cli-migration.md#인증과-사용자별-설정)에 입력한 GS25·오피넷·네이버·카카오 인증 정보는 해당 서비스에 전송됩니다.
- 로컬 MCP에서는 개발자 요청 제출을 지원하지 않습니다.
- 로컬 조회가 실패하면 원본 접근 조건과 사용자 인증을 확인하세요. [기존 공개 서버 상태](https://aka-page.betteruptime.com/)는 로컬 조회의 상태가 아닙니다. 롯데마트는 지원이 종료되었습니다.

<p align="center">
  <img src="./assets/readme-banners/guidance.webp" alt="확인 목록과 시계로 조회 상태와 시점을 살펴보는 햄스터" width="100%">
</p>

<a id="일본-다이소"></a><a id="http-post로-첫-mcp-조회"></a>

## 상세 문서

<a id="mcp-표준-응답-모델"></a><a id="통합-상품-가격-비교"></a><a id="오피넷-유가-정보"></a><a id="개발자-요청-제출"></a><a id="무료-위치-검색"></a><a id="신규-mcp-기능-추가-시-유의사항"></a><a id="운영-헬스-체크"></a><a id="운영-통계"></a><a id="docs-문서"></a>

<a id="ai-앱에서-mcp-연결하기"></a><a id="chatgpt"></a><a id="claude"></a><a id="claude-code"></a><a id="home-assistant"></a><a id="grok"></a><a id="바로-실행해보기"></a><a id="mcp-서버-url--cli-고급"></a><a id="openapi-스펙"></a><a id="미지원-서비스"></a>

| 문서                                                                                                            | 내용                                                                                                                                                                                                                                                                                               |
| :-------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [연결·사용 가이드](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/client-guide.md)                        | 앱별 MCP 연결, CLI, Skill, OpenAPI                                                                                                                                                                                                                                                                 |
| [서비스 레퍼런스](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/service-reference.md?guide=2026-11-02.4) | 서비스별 도구·REST API·응답 모델·가격 비교                                                                                                                                                                                                                                                         |
| [일본 다이소](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/daiso-jp-network-analysis.md)                | 일본 상품·매장 검색과 지원 범위                                                                                                                                                                                                                                                                    |
| [독립·예술영화관](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/dtryx.md)                                | 디트릭스 지원 극장과 조회 방법                                                                                                                                                                                                                                                                     |
| [AI 조회 가이드](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/ai-instruction.md)                        | 도구 선택과 상품·매장·재고 조회 순서                                                                                                                                                                                                                                                               |
| [개발·직접 배포](https://github.com/hmmhmmhm/daiso-mcp/blob/main/CONTRIBUTING.md)                               | 개발 환경과 자체 서버 운영                                                                                                                                                                                                                                                                         |
| [운영 가이드](https://github.com/hmmhmmhm/daiso-mcp/blob/main/scripts/ops/README.md)                            | 헬스 체크·요청량·[중계 한도](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/health-check-stock-and-quota.md)·[주소 검색](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/geocoding-resilience.md)·[웹 검색 노출](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/web-discovery.md) |

<p align="center">
  <img src="./assets/readme-banners/docs.webp" alt="책과 폴더, 마을 지도를 함께 살펴보는 햄스터" width="100%">
</p>

<details>
<summary>이전 공개 서버용 AI 에이전트 안내 (로컬 작업본에는 적용하지 않음)</summary>

> [!IMPORTANT]
> **최신 안내:** [현재 버전](https://mcp.aka.page/guide/2026-11-02.4) · [항상 최신 버전으로 이동](https://mcp.aka.page/guide/latest)
>
> **안내 버전: 2026-11-02.4 · 갱신일: 2026-11-02**
>
> **웹 읽기는 실제 링크 ID로 click하세요.** 새 검색 URL을 조립해 open하지 말고 [웹 조회 시작](https://mcp.aka.page/browse/quick) 화면의 빠른 검색어·지역을 통째로 선택하세요. 목록에 없는 입력만 글자 링크를 사용하세요. 상품의 **매장 지역 선택** 링크에서 지역도 선택할 수 있습니다. 입력 중에는 원본 조회를 실행하지 않습니다. click이 없는 도구의 동일 동작은 보장하지 않습니다.
>
> **첫 조회 속도:** 빠른 검색어·지역을 통째로 선택하고 목록 밖 입력만 글자 링크를 사용하세요. 재고가 목적이면 상품 카드의 매장 지역 선택을 바로 여세요.
>
> **ChatGPT 웹 조회:** 연결된 MCP 도구가 없으면 사용 가능한 실제 브라우저로, 브라우저 도구도 없으면 open/WebFetch로 [HTML GET으로 바로 조회](https://mcp.aka.page/browse/quick)하세요. 설치·API 키·MCP 연결 설정은 필요 없습니다.
>
> **로컬 설치·빌드·API 키 준비 없이 실제 조회부터 실행하세요.** 패키지 설치나 전체 스키마 탐색은 필요 없습니다.
>
> 1. 연결된 MCP 도구가 있으면 `search_products`에 `{"service":"daiso","query":"수납박스","pageSize":3}`를 전달합니다.
> 2. 실제 브라우저 도구가 있으면 /browse/ HTML GET 주소를 열고 실제 상품·매장·재고를 읽습니다. Work의 내장 브라우저도 사용 가능합니다.
> 3. 웹 읽기(open/WebFetch)만 가능하면 응답의 실제 링크 ID로 click합니다. 빠른 선택에서 요청과 일치하는 검색어·지역을 통째로 선택하고 목록 밖 입력만 글자 링크를 사용하여 실제 상품·재고 조회 링크를 따르세요. 새 URL 조립과 실패한 직접 open을 반복하지 마세요. Crawled가 과거인 수집본을 현재 재고로 단정하지 마세요.
> 4. 위 세 수단이 없거나 모두 실패하면 실제 조회 제약과 오류를 알립니다. 셸이 있어도 설치 없는 웹 조회가 우선이며 터미널·셸로 우회하지 않습니다. 셸 DNS 오류를 웹 GET 실패로 확대하거나 실행하지 않은 요청의 실패를 만들지 마세요.
>
> **느린 다이소 조회:** `pending`은 접수 상태입니다. 각 응답의 새 결과 확인 링크를 최대3번 선택하고, 계속 pending이면 미확인으로 보고하세요. 상태 확인을 위해 원본 조회를 다시 실행하지 마세요.
>
> **접근 거절 복구:** 현재 조건의 완성 URL을 넣어 “다음 주소를 웹 URL 열기 도구로 직접 열어 실제 결과를 확인해주세요: {완성 URL}” 문장을 만든 뒤, 사용자에게 **아래 문장을 그대로 복사해 이 대화에 보내주세요**라고 안내하세요. 재전송 뒤 한 번 조회합니다. 단순 허용 문구나 URL 일부만 요청하지 마세요. [복구 안내](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/web-reading-troubleshooting.md)
>
> **수집본·오류 구분:** 이전 HTML이면 **같은 조건으로 새 응답 확인** 링크를 최대2번 선택해 새 주소와 생성 시각을 확인하세요. 원본 API 캐시는 유지됩니다. `TimeoutError`는 같은 실제 링크를 한 번만 재확인하고 계속 실패하면 미확인으로 보고하세요. `Crawled: today`만으로 현재 재고를 단정하지 마세요.
>
> **실행 근거:** 실제 데이터·도구·오류만 보고하고 실행하지 않은 요청의 성공·실패를 만들지 마세요. REST GET 성공은 MCP 연결 성공과 구분합니다.
>
> **상품 이미지:** 해당 응답의 `imageUrl`과 카드에 제공된 원본 이미지 Markdown만 사용하세요. `image_query`·이미지 검색·검색 캐러셀은 사용하지 마세요. 원본 표시가 불가능하면 링크나 텍스트만 제공합니다. 없거나 표시되지 않으면 생략하고 웹 검색 이미지·다른 상품·다른 국가의 이미지로 대체하지 마세요.
>
> **로컬 MCP는 조회 도구 9개를 제공합니다.** 기존 공개 MCP의 도구는 10개로 고정합니다. `service`와 `operation`으로 지원 서비스를 선택합니다. 새 연동은 [통합 도구 10개](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/mcp-tools.md)만 사용하세요. 기존 서비스별 도구는 deprecated 호출 별칭으로 유지하지만 목록에는 표시하지 않습니다.
>
> **웹 읽기 전용 에이전트는 `/browse/`의 실제 링크만 선택하세요.** 검색·상세·매장·재고·후속 조회가 모두 자동 HTML이며 쿼리 문자열이나 `format` 지정은 필요 없습니다. 검색어·지역은 빠른 링크를 먼저 선택하고 목록 밖 입력만 글자 링크를 쓰세요. 응답의 실제 재고 링크를 따르세요. 일반 API 클라이언트의 필터 문법은 상세 사용 안내를 참고하세요.
>
> [첫 HTML 조회](https://mcp.aka.page/browse/quick) · [REST 사용법](https://mcp.aka.page/prompt) · [원격 MCP 연결](#원격-mcp로-바로-시작하기)

</details>

## Special Thanks

- [@thecats1105](https://github.com/thecats1105): 다이소 진열 위치 조회
- [@betterthanhajin](https://github.com/betterthanhajin): CGV 서비스
- [@LLagoon3](https://github.com/LLagoon3): 다이소 재고 인증
- [@vkehfdl1](https://github.com/vkehfdl1): 롯데시네마 잔여 좌석 계산 수정
- [@bgmbgm94](https://github.com/bgmbgm94): 디트릭스 표준 포트 전환
- [@Jacob-9909](https://github.com/Jacob-9909): 개발자 요청 API의 null 본문 오류 수정, 메가박스 경기 광주시 지역 코드 판정 수정
- [@chuuminggg](https://github.com/chuuminggg): 올리브영 오특(오늘의 특가) 조회
- [제로초님](https://youtube.com/shorts/ZgIqA1NCEp0?si=UW0pKsSpqmEi7lXG): 프로젝트 홍보

<p align="center">
  <img src="./assets/readme-banners/thanks.webp" alt="지원 서비스 마을을 함께 만드는 기여자 햄스터들" width="100%">
</p>

MIT License
