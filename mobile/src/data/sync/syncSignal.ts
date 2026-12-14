type SyncListener = () => void | Promise<void | boolean>;

const listeners = new Set<SyncListener>();

export function subscribeToSyncRequests(listener: SyncListener): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function requestSync(): void {
  for (const listener of listeners) {
    void listener();
  }
}

export async function requestSyncAndWait(): Promise<boolean> {
  const results = await Promise.all(Array.from(listeners, (listener) => listener()));
  return results.length > 0 && results.every(result => result !== false);
}
