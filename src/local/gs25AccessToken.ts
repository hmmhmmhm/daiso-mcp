// 헤더로 전송할 수 없는 키는 원본 요청 전에 거릅니다. 권한은 서비스에서 확인합니다.
export function validLocalGs25ApiKey(value: string): boolean {
  return /^[!-~]+$/.test(value);
}

/** Check only JWT shape and expiry; the provider still verifies signature and authorization. */
export function localGs25AccessTokenState(value: string): 'usable' | 'expiring' | 'invalid' {
  if (value.length > 8192 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(value)) return 'invalid';
  try {
    const payload: unknown = JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString('utf8'));
    if (!payload || typeof payload !== 'object' || !('exp' in payload) || typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return 'invalid';
    return payload.exp * 1000 > Date.now() + 60000 ? 'usable' : 'expiring';
  } catch {
    return 'invalid';
  }
}
