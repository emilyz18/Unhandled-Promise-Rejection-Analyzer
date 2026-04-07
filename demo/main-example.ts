// ── Rejection sources: throw + reject() ─────────────────────────

async function fetchUser(id: number): Promise<{ id: number; name: string }> {
  if (id <= 0) throw new Error("Invalid user ID");
  return { id, name: "user_" + id };
}

const saveAuditLog = (action: string): Promise<void> => {
  return new Promise((resolve, reject) => {
    if (!action) reject(new Error("Empty action"));
    else resolve();
  });
};

const fetchPermissions = async (userId: number): Promise<string[]> => {
  return userId === 1 ? ["read", "write"] : ["read"];
};

// ── Helper chain: Helper → Logger ────────────────────────────────

const logAndValidate = async (userId: number, action: string): Promise<boolean> => {
  const perms = await fetchPermissions(userId);
  return perms.includes("write");
};

const enrichUserData = async (userId: number): Promise<any> => {
  const user = await fetchUser(userId);
  const perms = await fetchPermissions(userId);
  return { ...user, permissions: perms };
};

// ── Simple service class ────────────────────────────────────────

class UserService {
  async updateUser(id: number, name: string): Promise<void> {
    const user = await fetchUser(id);
    user.name = name;
  }
}

// ── Handled: await inside try/catch ─────────────────────────────

async function loadUserSafe(id: number): Promise<void> {
  try {
    const user = await enrichUserData(id);
    console.log(user);
  } catch (e) {
    console.error("Failed:", e);
  }
}

// ── Unhandled: await without try/catch ──────────────────────────

async function loadUserUnsafe(id: number): Promise<void> {
  enrichUserData(1)
  await saveAuditLog(`viewed_user_${id}`);
}

// ── Unobserved: promise never awaited ───────────────────────────

function fireAndForget(userId: number): void {
  fetchUser(userId);
  void saveAuditLog("background_task");
}

// ── If/else path conditions ─────────────────────────────────────

async function conditionalFetch(isAdmin: boolean): Promise<void> {
  if (isAdmin) {
    const perms = await fetchPermissions(1);
    if (perms.includes("write")) {
      await saveAuditLog("admin_accessed");
    }
  } else {
    saveAuditLog("unauthorized access attempt");
  }
}

// ── Loops: for-of, while, for ───────────────────────────────────

async function processUsers(ids: number[]): Promise<void> {
  for (const id of ids) {
    const user = await enrichUserData(id);
  }
}

async function retryFetch(maxRetries: number): Promise<void> {
  let i = 0;
  while (i < maxRetries) {
    try {
      await fetchUser(1);
      break;
    } catch (e) {
      await saveAuditLog(`retry_${i}`);
      i++;
    }
  }
}

const batchAudit = async (actions: string[]): Promise<void> => {
  for (let i = 0; i < actions.length; i++) {
    await logAndValidate(1, actions[i]);
  }
};

// ── Direct recursion ────────────────────────────────────────────

async function retryWithBackoff(id: number, attempts: number): Promise<void> {
  try {
    const user = await enrichUserData(id);
    await saveAuditLog("fetch_success");
  } catch (e) {
    if (attempts > 0) {
      await saveAuditLog(`attempt_${attempts}`);
      await retryWithBackoff(id, attempts - 1);
    }
  }
}

// ── Mutual recursion ────────────────────────────────────────────

async function syncUser(id: number): Promise<void> {
  await syncPermissions(user.id);
}

async function syncPermissions(userId: number): Promise<void> {
  const perms = await fetchPermissions(userId);
  if (perms.length === 0) {
    await saveAuditLog("re_syncing_user");
    await syncUser(userId);
  }
}

// ── Entry point ─────────────────────────────────────────────────

async function main() {
  const service = new UserService();
  
  await loadUserSafe(42);

  try {
    await loadUserUnsafe(-5);
  } catch (e) {
      console.error("Failed:", e);
  }

  await loadUserUnsafe(-5);
  let y = 0;

  if (y > 0)
    await service.updateUser(2, "Alice");

  await conditionalFetch(true);
  fireAndForget(99);

  await processUsers([1, 2, 3]);

  await retryFetch(3);
  await batchAudit(["login", "logout"]);
  await retryWithBackoff(5, 3);
  await syncUser(1);
}

main();
