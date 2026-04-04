// example.ts
// unhandled: A promise is created but its result is ignored
// unobserved: A promise is created but never awaited or chained
// ── Promise sources ─────────────────────────────────────────────

async function fetchUser(id: number): Promise<{ id: number; name: string }> {
  if (id <= 0) throw new Error("Invalid user ID");
  return { id, name: "user_" + id };
}

async function fetchPermissions(userId: number): Promise<string[]> {
  if (userId > 1000) throw new Error("User not in permissions DB");
  return userId === 1 ? ["read", "write"] : ["read"];
}

function saveAuditLog(action: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!action) reject(new Error("Empty action"));
    else resolve();
  });
}

// ── Mid-layer function ──────────────────────────────────────────

async function loadUserProfile(id: number): Promise<void> {
  const user = await fetchUser(id);
  const perms = await fetchPermissions(user.id);
  console.log(user, perms);
}

// ── Complex async function ──────────────────────────────────────

async function authorizeAction(
  requesterId: number,
  targetId: number,
  action: string,
): Promise<boolean> {
  let requester;

  try {
    requester = await fetchUser(requesterId); // HANDLED
  } catch {
    return false;
  }

  const target = await fetchUser(targetId); // UNHANDLED

  if (requesterId === targetId) {
    saveAuditLog("self-action"); // UNOBSERVED
  }

  const perms = await fetchPermissions(requester.id); // UNHANDLED

  return perms.includes(action);
}

// ── Promise-chain syntax ────────────────────────────────────────

function notifyUser(userId: number, message: string): void {
  // HANDLED
  fetchUser(userId)
    .then((u) => console.log(`Notifying ${u.name}: ${message}`))
    .catch((e) => console.error("Notify failed:", e));

  // UNHANDLED
  let x = 1;
  if (x > 0) {
    fetchUser(userId).then((u) => saveAuditLog(`notified:${u.id}`));
  }

  // UNOBSERVED
  fetchPermissions(userId);
}

// ── main ───────────────────────────────────────────────────────

async function main() {
  console.log("Starting main");

  // HANDLED (propagated, since function calls inside loadUserProfile are not handled)
  try {
    await loadUserProfile(42);
  } catch (e) {
    console.error(e);
  }

  // UNHANDLED
  const ok = await authorizeAction(1, -5, "write");
  console.log(ok);

  // UNOBSERVED
  loadUserProfile(7);

  // normal function call
  let y = 2;
  if (y > 1) {
    notifyUser(1, "Your session is expiring");
  }
}

main();
