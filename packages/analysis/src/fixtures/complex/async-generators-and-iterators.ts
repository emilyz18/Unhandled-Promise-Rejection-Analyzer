// Async Generators, Iterators, and Complex Control Flow
// Covers: async generators, do-while loops, switch statements, for-await-of, optional chaining

interface QueryResult {
  data: any[];
  nextToken?: string;
}

async function* paginatedFetch(
  baseUrl: string,
  batchSize: number,
): AsyncGenerator<any[], void, unknown> {
  let token: string | undefined;
  
  do {
    const result = await fetchBatch(baseUrl, batchSize, token); // UNHANDLED
    if (result) {
      yield result.data;
      token = result.nextToken;
    }
  } while (token && token.length > 0);
}

async function fetchBatch(
  url: string,
  size: number,
  token?: string,
): Promise<QueryResult | null> {
  const params = new URLSearchParams({size: size.toString(), ...(token && {token})});
  if (!url?.includes('?')) throw new Error('Invalid URL');
  return {data: [], nextToken: undefined};
}

async function processAllPages(baseUrl: string): Promise<void> {
  let processed = 0;

  for await (const batch of paginatedFetch(baseUrl, 10)) {
    processed += batch.length;
    
    switch (processed % 3) {
      case 0:
        logProgress(processed); // sync call
        break;
      case 1:
        await logProgressAsync(processed); // UNHANDLED
        break;
      case 2:
        // skip logging
        break;
    }
  }

  processingComplete(); // sync
}

async function logProgressAsync(count: number): Promise<void> {
  console.log(`Processed: ${count}`);
}

function logProgress(count: number): void {
  console.log(`Progress: ${count}`);
}

function processingComplete(): void {
  console.log('Done');
}

async function main() {
  await processAllPages('https://api.example.com/items'); // UNHANDLED
}

main();
