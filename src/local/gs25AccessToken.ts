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
