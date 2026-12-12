/** Sends an assistant request, retrying once or twice when the failure is a connection problem or the
 *  service is busy (never for a rate limit, a paused assistant or a setup problem, where retrying can't help). */
export function shouldRetry(status: number | undefined, networkError: boolean): boolean {
  if (networkError) return true;
  return status === 502 || status === 503 || status === 504 || status === 500;
}

export async function fetchWithRetry(
  send: () => Promise<Response>,
  opts: { retries?: number; delayMs?: number; onRetry?: (attempt: number) => void; sleep?: (ms: number) => Promise<void> } = {}
): Promise<Response> {
  const retries = opts.retries ?? 2;
  const delay = opts.delayMs ?? 1500;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await send();
      if (res.ok || !shouldRetry(res.status, false) || attempt === retries) return res;
      lastErr = res;
    } catch (err) {
      lastErr = err;
      if (attempt === retries) throw err;
    }
    opts.onRetry?.(attempt + 1);
    await sleep(delay * (attempt + 1));
  }
  if (lastErr instanceof Response) return lastErr;
  throw lastErr;
}

/** Plain explanation shown in the chat when the assistant couldn't answer. */
export function explainAssistantFailure(err: { status?: number; monthly?: boolean; message?: string } | null | undefined): string {
  if (err?.status === 429 && err.monthly) return err.message || 'You have used this month\'s allowance for the assistant.';
  if (err?.status === 429) return 'You have reached the limit of questions for this hour. Try again later.';
  if (err?.status && err.status >= 500) return 'The assistant is busy right now. We tried three times. Your question is still in the box below, press Try again in a minute.';
  return 'We could not reach the assistant, even after trying three times. Check your connection, then press Try again. Your question has not been lost.';
}
