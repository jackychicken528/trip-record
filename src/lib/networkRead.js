// The deadline includes response-body reads, not only response headers.
// Use this for reads only: aborting a write does not undo a server commit.
export async function withReadTimeout(operation, timeoutMs = 10000) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error('The connection timed out. Please try again.');
          error.name = 'TimeoutError';
          reject(error);
          controller.abort();
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
