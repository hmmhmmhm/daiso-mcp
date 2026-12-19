/** 잘못된 옵션을 전체 서비스 실조회로 해석하지 않습니다. */
export function smokeOptions(args: string[], mode: 'cli' | 'mcp') {
  if (args.length === 0) return {};
  if (mode === 'mcp' && args.length === 1 && args[0] === '--tools-only') {
    return { toolsOnly: true };
  }
  const service =
    args.length === 2 && args[0] === '--service'
      ? args[1]
      : args.length === 1 && args[0].startsWith('--service=')
        ? args[0].slice('--service='.length)
        : '';
  if (!/^[a-z0-9_]+$/.test(service)) {
    throw new Error(
      `사용법: npm run ${mode}:smoke -- --service 서비스명` +
        (mode === 'mcp' ? ' 또는 npm run mcp:smoke -- --tools-only' : ''),
    );
  }
  return { service };
}

/** 오류 응답에 섞일 수 있는 키나 인증 URL이 콘솔에 남지 않게 합니다. */
export function smokeErrorWriter(write: (text: string) => void, endpoint?: string) {
  const secrets = Object.entries(process.env)
    .filter(([name, value]) => value && /^(?:KAKAO|NAVER|ZYTE|GS25|OPINET)_/.test(name))
    .map(([, value]) => value as string);
  if (endpoint && endpoint !== 'stdio') secrets.push(endpoint);
  return (message: string) => {
    for (const value of secrets) message = message.replaceAll(value, '[숨김]');
    write(message.replace(/(https?:\/\/)[^\s"']+/gi, '$1[숨김]').slice(0, 1500));
  };
}
