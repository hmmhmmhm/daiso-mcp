/**
 * 개인정보 처리방침 페이지
 *
 * 서비스의 개인정보 처리방침을 제공합니다.
 */

/**
 * 개인정보 처리방침 텍스트 생성
 */
export function generatePrivacyText(baseUrl: string): string {
  return `# 개인정보 처리방침

서비스 URL: ${baseUrl}

## 처리하는 정보

상품·매장·재고 조회를 위해 검색어, 매장 정보 또는 사용자가 입력한 위치를 처리하고 해당 서비스 제공자에게 조회에 필요한 정보를 전달할 수 있습니다. Cloudflare 등 서비스 운영에 사용하는 제공자도 요청을 처리합니다.

개발자 요청을 제출하면 제목, 요청 내용, 재현 방법, 기대·실제 결과 및 사용자가 제공한 추가 정보가 Supabase에 저장될 수 있습니다. 이 내용에 개인정보나 비밀번호, 인증정보를 입력하지 마세요.

## 보관과 삭제

개발자 요청의 90일 자동 삭제는 아직 운영에 적용되지 않았습니다. 삭제 요청을 접수할 비공개 연락 방법과 본인 확인 절차를 마련 중입니다. 공개 GitHub 이슈에 개인정보를 남기지 마세요.

## 문의

개인정보를 포함하지 않는 일반 문의는 GitHub 저장소의 이슈를 이용할 수 있습니다. 이 안내는 운영 절차가 확인되면 갱신합니다.
`;

}

/**
 * 개인정보 처리방침 HTML 생성
 */
export function generatePrivacyHtml(baseUrl: string): string {
  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>개인정보 처리방침 - 다이소 MCP API</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.6;
      color: #333;
      max-width: 800px;
      margin: 0 auto;
      padding: 40px 20px;
      background: #f9fafb;
    }
    h1 {
      font-size: 2rem;
      margin-bottom: 0.5rem;
      color: #111;
    }
    h2 {
      font-size: 1.25rem;
      margin-top: 2rem;
      margin-bottom: 1rem;
      color: #111;
      border-bottom: 2px solid #e5e7eb;
      padding-bottom: 0.5rem;
    }
    p { margin-bottom: 1rem; }
    ul {
      margin-bottom: 1rem;
      padding-left: 1.5rem;
    }
    li { margin-bottom: 0.5rem; }
    .date { color: #666; margin-bottom: 2rem; }
    .highlight {
      background: #fef3c7;
      padding: 1rem;
      border-radius: 8px;
      border-left: 4px solid #f59e0b;
      margin: 1.5rem 0;
    }
    .summary {
      background: #d1fae5;
      padding: 1.5rem;
      border-radius: 8px;
      margin-top: 2rem;
      text-align: center;
      font-weight: 600;
      color: #065f46;
    }
    hr {
      border: none;
      border-top: 1px solid #e5e7eb;
      margin: 2rem 0;
    }
    code {
      background: #f3f4f6;
      padding: 0.2rem 0.4rem;
      border-radius: 4px;
      font-size: 0.9rem;
    }
  </style>
</head>
<body>
  <h1>개인정보 처리방침</h1>
  <p>서비스 URL: <code>${baseUrl}</code></p>
  <h2>처리하는 정보</h2>
  <p>상품·매장·재고 조회를 위해 검색어, 매장 정보 또는 사용자가 입력한 위치를 처리하고 해당 서비스 제공자에게 조회에 필요한 정보를 전달할 수 있습니다. Cloudflare 등 서비스 운영에 사용하는 제공자도 요청을 처리합니다.</p>
  <p>개발자 요청을 제출하면 제목, 요청 내용, 재현 방법, 기대·실제 결과 및 사용자가 제공한 추가 정보가 Supabase에 저장될 수 있습니다. 이 내용에 개인정보나 비밀번호, 인증정보를 입력하지 마세요.</p>
  <h2>보관과 삭제</h2>
  <p>개발자 요청의 90일 자동 삭제는 아직 운영에 적용되지 않았습니다. 삭제 요청을 접수할 비공개 연락 방법과 본인 확인 절차를 마련 중입니다. 공개 GitHub 이슈에 개인정보를 남기지 마세요.</p>
  <h2>문의</h2>
  <p>개인정보를 포함하지 않는 일반 문의는 GitHub 저장소의 이슈를 이용할 수 있습니다. 이 안내는 운영 절차가 확인되면 갱신합니다.</p>
</body>
</html>`;
}

/**
 * 개인정보 처리방침 HTML 응답 생성
 */
export function createPrivacyResponse(baseUrl: string): Response {
  const html = generatePrivacyHtml(baseUrl);

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}

/**
 * 개인정보 처리방침 텍스트 응답 생성
 */
export function createPrivacyTextResponse(baseUrl: string): Response {
  const text = generatePrivacyText(baseUrl);

  return new Response(text, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
