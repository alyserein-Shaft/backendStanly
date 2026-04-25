export interface RetryOptions {
  retries?: number;
  minDelayMs?: number;
  maxDelayMs?: number;
  backoffFactor?: number;
  jitter?: boolean;
  onRetry?: (attempt: number, error: Error) => void | Promise<void>;
}

const sleep = (duration: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, duration);
  });

export async function retryOperation<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const {
    retries = 3,
    minDelayMs = 250,
    maxDelayMs = 2000,
    backoffFactor = 2,
    jitter = true,
    onRetry,
  } = options;

  let attempt = 0;
  let delay = Math.max(0, minDelayMs);
  let lastError: Error | null = null;

  while (attempt <= retries) {
    try {
      return await operation();
    } catch (error) {
      lastError = error as Error;
      if (attempt === retries) {
        break;
      }

      attempt += 1;

      if (onRetry) {
        await onRetry(attempt, lastError);
      }

      const jitterMultiplier = jitter ? 1 + Math.random() * 0.5 : 1;
      const sleepDuration = Math.min(maxDelayMs, delay * jitterMultiplier);
      await sleep(sleepDuration);
      delay = Math.min(delay * backoffFactor, maxDelayMs);
    }
  }

  throw lastError ?? new Error('Retry operation failed without throwing an error.');
}
