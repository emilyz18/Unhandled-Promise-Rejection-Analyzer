// Mutual Recursion, Arrow Functions, and Promise Race
// Covers: mutual recursion, arrow function declarations, Promise.race, optional chaining chains

const isEven = async (n: number): Promise<boolean> => {
  if (n === 0) return true;
  if (n < 0) throw new Error("Negative number");
  return await isOdd(n - 1);
};

const isOdd = async (n: number): Promise<boolean> => {
  if (n === 0) return false;
  if (n < 0) throw new Error("Negative number");
  return await isEven(n - 1);
};

async function racingFetch(urls: string[]): Promise<any> {
  const fetchPromises = urls.map((url) =>
    (async () => {
      const result = await safeFetch(url);
      return result?.data;
    })(),
  );

  try {
    return await Promise.race(fetchPromises);
  } catch (e) {
    console.error("All fetches failed:", e);
    throw e;
  }
}

async function safeFetch(url: string): Promise<{ data: any } | null> {
  try {
    if (!url) return null;
    const response = await fetch(url);
    return await response.json();
  } catch (e) {
    return null;
  }
}

async function chainedOperations(): Promise<void> {
  const isNum5Even = await isEven(5);
  console.log("5 is even:", isNum5Even);
}

async function main() {
  const result = await racingFetch(["url1", "url2", "url3"]);
  await chainedOperations();
}

main();
