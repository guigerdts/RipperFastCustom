/**
 * Key/value storage scoped to the running plugin session.
 *
 * This service stays in memory. Durable storage belongs to the profile
 * repository, which writes through the host file system into the plugin data
 * folder; nothing here duplicates that store.
 */
export interface StorageService {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export function createInMemoryStorage(): StorageService {
  const values = new Map<string, string>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => {
      values.set(key, value);
    },
    remove: (key) => {
      values.delete(key);
    },
  };
}
