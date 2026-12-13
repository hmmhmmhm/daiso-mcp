/** Remove raw and common URL-encoded representations of known credentials from errors. */
export function redactSecrets(message: string, secrets: string[]): string {
  let result = message;
  const variants = new Set<string>();
  for (const secret of secrets) {
    if (!secret) continue;
    variants.add(secret);
    variants.add(JSON.stringify(secret).slice(1, -1));
    variants.add(encodeURIComponent(secret));
    variants.add(new URLSearchParams({ value: secret }).toString().slice('value='.length));
  }
  for (const secret of [...variants].sort((a, b) => b.length - a.length)) {
    result = result.split(secret).join('[REDACTED]');
  }
  return result;
}

/** Body-stream errors can also contain a request URL or provider credentials. */
export async function readTextSafely(response: Response, secrets: string[]): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    throw new Error(redactSecrets(error instanceof Error ? error.message : String(error), secrets));
  }
}
