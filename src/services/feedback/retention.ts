/** Deletes expired feedback only after an operator enables retention. */
export interface FeedbackRetentionBindings {
  FEEDBACK_RETENTION_ENABLED?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export async function purgeExpiredFeedback(
  env: FeedbackRetentionBindings,
  now = new Date(),
): Promise<void> {
  if (env.FEEDBACK_RETENTION_ENABLED !== 'true') return;
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key || !env.SUPABASE_URL || !Number.isFinite(now.getTime())) {
    throw new Error('Feedback retention configuration invalid');
  }
  let base: URL;
  try {
    base = new URL(env.SUPABASE_URL);
  } catch {
    throw new Error('Feedback retention configuration invalid');
  }
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
    throw new Error('Feedback retention configuration invalid');
  }
  const url = new URL('/rest/v1/agent_requests', base);
  const cutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();
  url.searchParams.set('created_at', `lt.${cutoff}`);
  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: 'DELETE',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Prefer: 'return=minimal',
        'Content-Profile': 'public',
      },
    });
  } catch {
    throw new Error('Feedback retention failed');
  }
  if (response.status !== 204) throw new Error('Feedback retention failed');
}
