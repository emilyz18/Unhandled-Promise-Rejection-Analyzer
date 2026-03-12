// This is the source code that will be analyzed.
// It contains one handled and one unhandled promise.

async function fetchUser(id: number): Promise<string> {
  if (id <= 0) {
    throw new Error("Invalid ID");
  }
  return "user_" + id;
}

async function main() {
  // HANDLED: wrapped in try/catch
  try {
    const user = await fetchUser(1);
    console.log(user);
  } catch (e) {
    console.error(e);
  }

  // UNHANDLED: no try/catch
  const user2 = await fetchUser(-1);
  console.log(user2);
}
