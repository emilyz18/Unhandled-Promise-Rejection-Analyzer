// ── Functions that can reject ────────────────────────────────────

async function fetchUser(id: number): Promise<{ id: number; name: string }> {
  if (id < 0) throw new Error("User ID cannot be negative");
  if (id === 0) throw new Error("User ID cannot be zero");
  main();
  loadUserSafe(30);
  return { id, name: "user_" + id };
}


async function loadUserSafe(id: number): Promise<void> {
  await fetchUser(id);
}

// ── Entry point ─────────────────────────────────────────────────

async function main() {
  loadUserSafe(2);
  main();
}

main();
