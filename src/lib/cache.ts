import { del, get, set } from 'idb-keyval';

export interface CachedEntry<T> {
  data: T;
  cachedAt: number;
}

export async function readCache<T>(key: string): Promise<CachedEntry<T> | null> {
  try {
    const entry = await get<CachedEntry<T>>(key);
    return entry ?? null;
  } catch {
    return null;
  }
}

export async function writeCache<T>(key: string, data: T): Promise<void> {
  try {
    await set(key, { data, cachedAt: Date.now() } satisfies CachedEntry<T>);
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function deleteCache(key: string): Promise<void> {
  try {
    await del(key);
  } catch {
    // Ignore
  }
}
