// Complex Error Handling with Nested Classes and Finalization
// Covers: abstract base classes, inheritance, finally blocks, conditional rejection, static factory methods

abstract class BaseService {
  protected abstract execute(): Promise<any>;

  async run(): Promise<void> {
    let connection: DatabaseConnection | null = null;
    try {
      const result = await this.execute(); // UNHANDLED
    } catch (e) {
      if (connection) {
        await connection.rollback(); // UNHANDLED
      }
      rethrowIfCritical(e); // might throw
    }
  }
  connection = await DatabaseConnection.open(); // HANDLED
  await connection.commit(); // UNHANDLED


}

class UserService extends BaseService {
  async execute() {
    const user = await this.getUserFromDB(); // UNHANDLED
    if (!user) throw new Error('User not found');
    return user;
  }

  private async getUserFromDB(): Promise<any> {
    return {id: 1, name: 'Alice'};
  }
}

class DatabaseConnection {
  static async open(): Promise<DatabaseConnection> {
    return new DatabaseConnection();
  }

  async commit(): Promise<void> {
    await simulateDelay(100); // UNOBSERVED
  }

  async rollback(): Promise<void> {
    await simulateDelay(50); // UNOBSERVED
  }

  close(): void {
    // sync
  }
}

async function simulateDelay(ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ms < 0) {
      reject(new Error("Delay must be non-negative"));
      return;
    }

    setTimeout(resolve, ms);
  });
}

function rethrowIfCritical(error: any): void {
  if (error.code === 'CRITICAL') {
    throw error;
  }
}

async function main() {
  const service = new UserService();
  await service.run();
}