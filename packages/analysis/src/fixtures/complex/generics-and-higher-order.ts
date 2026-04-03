// Generics, Higher-Order Functions, and Promise.all
// Covers: generic types, higher-order functions, Promise.all pattern, parametric polymorphism

async function fetchResource<T>(url: string): Promise<T> {
  if (!url.startsWith('http')) throw new Error('Invalid URL');
  return {id: 1} as T;
}

function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number,
): () => Promise<T> {
  return async () => {
    let lastError: Error | null = null;
    for (let i = 0; i < maxRetries; i++) {
      try {
        return await fn(); // HANDLED
      } catch (e) {
        lastError = e as Error;
      }
    }
    throw lastError; // rejection point
  };
}

async function loadMultipleResources<T extends {id: number}>(
  urls: string[],
): Promise<T[]> {
  const promises = urls.map(url => fetchResource<T>(url)); // UNOBSERVED (map assignment)
  
  try {
    return await Promise.all(promises); // HANDLED
  } catch (e) {
    console.error('Batch load failed:', e);
    return [];
  }
}

async function main() {
  const retryableFetch = withRetry(
    () => fetchResource<{id: number}>('https://api.example.com/data'),
    3,
  );
  
  const result = await retryableFetch(); // UNHANDLED
  const batch = await loadMultipleResources(['url1', 'url2']); // HANDLED
}

main();
