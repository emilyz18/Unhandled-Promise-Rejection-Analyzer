// Classes with Methods and Async Patterns
// Covers: instance methods, static methods, interface implementation, class constructors

interface DataStore {
  get(key: string): Promise<any>;
  set(key: string, value: any): Promise<void>;
}

class CacheManager implements DataStore {
  private cache = new Map<string, any>();

  async get(key: string): Promise<any> {
    if (this.cache.has(key)) {
      return this.cache.get(key);
    }
    const value = await this.fetchRemote(key);
    this.cache.set(key, value);
    return value;
  }

  async set(key: string, value: any): Promise<void> {
    this.cache.set(key, value);
    await this.persistToRemote(key, value); // UNHANDLED
  }

  private async fetchRemote(key: string): Promise<any> {
    if (!key) throw new Error("Invalid key");
    return { data: "cached_" + key };
  }

  private async persistToRemote(key: string, value: any): Promise<void> {
    if (value === null) throw new Error("Cannot persist null");
  }

  static async create(initialData: Record<string, any>): Promise<CacheManager> {
    const manager = new CacheManager();
    for (const [key, value] of Object.entries(initialData)) {
      await manager.set(key, value); // UNHANDLED
    }
    return manager;
  }
}

async function main() {
  const cache = await CacheManager.create({ foo: "bar" }); // UNHANDLED
  const value = await cache.get("foo"); // UNHANDLED
}

main();
