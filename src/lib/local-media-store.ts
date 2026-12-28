/**
 * Browser-side IndexedDB store for local-first Studio media uploads.
 * Keeps large video/audio/image files off Wasabi S3 until the user explicitly
 * clicks "Upload to Cloud", while allowing timeline edits (`blocks_json`) to
 * persist in the database.
 */

export interface LocalMediaRecord {
  id: string;
  projectId: string;
  name: string;
  type: string;
  size: number;
  duration?: number;
  width?: number;
  height?: number;
  created_at: string;
  blob: Blob;
}

export interface LocalMediaSummary extends Omit<LocalMediaRecord, "blob"> {
  localUrl: string;
}

export interface LocalMediaCloudSyncedDetail {
  projectId: string;
  localMediaId: string;
  localUrl?: string;
  cloudUrl: string;
  assetId?: string;
}

export const LOCAL_MEDIA_UPDATED_EVENT = "local-media-updated";
export const LOCAL_MEDIA_CLOUD_SYNCED_EVENT = "local-media-cloud-synced";

const DB_NAME = "muejam_local_media_v1";
const DB_VERSION = 1;
const STORE_NAME = "media";

const objectUrlCache = new Map<string, string>();
let dbPromise: Promise<IDBDatabase> | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error("IndexedDB is not available in this environment."));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("by_project", "projectId", { unique: false });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error("Failed to open local media IndexedDB."));
    };
  });

  return dbPromise;
}

export function getOrCreateLocalObjectUrl(id: string, blob: Blob, preferredUrl?: string): string {
  const existing = objectUrlCache.get(id);
  if (existing) return existing;

  const url =
    preferredUrl && preferredUrl.startsWith("blob:")
      ? preferredUrl
      : URL.createObjectURL(blob);
  objectUrlCache.set(id, url);
  return url;
}

export function emitLocalMediaUpdated(projectId: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(LOCAL_MEDIA_UPDATED_EVENT, { detail: { projectId } }),
  );
}

export function emitLocalMediaCloudSynced(detail: LocalMediaCloudSyncedDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(LOCAL_MEDIA_CLOUD_SYNCED_EVENT, { detail }),
  );
}

export async function saveLocalMedia(
  record: LocalMediaRecord,
  options?: { preferredUrl?: string; emitEvent?: boolean },
): Promise<string> {
  const url = getOrCreateLocalObjectUrl(record.id, record.blob, options?.preferredUrl);

  if (isIndexedDbAvailable()) {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Failed to save local media."));
    });
  }

  if (options?.emitEvent !== false) {
    emitLocalMediaUpdated(record.projectId);
  }
  return url;
}

export async function updateLocalMediaMeta(
  id: string,
  meta: Partial<Pick<LocalMediaRecord, "name" | "duration" | "width" | "height">>,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const existing = await getLocalMediaRecord(id);
  if (!existing) return;

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.put({
      ...existing,
      ...meta,
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Failed to update local media metadata."));
  });
}

export async function getLocalMediaRecord(id: string): Promise<LocalMediaRecord | null> {
  if (!isIndexedDbAvailable() || !id) return null;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => resolve((req.result as LocalMediaRecord) || null);
    req.onerror = () => reject(req.error || new Error("Failed to read local media."));
  });
}

export async function getLocalMediaObjectUrl(id: string): Promise<string | null> {
  const cached = objectUrlCache.get(id);
  if (cached) return cached;

  const record = await getLocalMediaRecord(id);
  if (!record?.blob) return null;
  return getOrCreateLocalObjectUrl(record.id, record.blob);
}

export async function listLocalMediaByProject(
  projectId: string,
): Promise<LocalMediaSummary[]> {
  if (!isIndexedDbAvailable() || !projectId) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const index = store.index("by_project");
    const req = index.getAll(projectId);
    req.onsuccess = () => {
      const records = (req.result as LocalMediaRecord[]) || [];
      records.sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
      const summaries: LocalMediaSummary[] = records.map(({ blob, ...rest }) => ({
        ...rest,
        localUrl: getOrCreateLocalObjectUrl(rest.id, blob),
      }));
      resolve(summaries);
    };
    req.onerror = () => reject(req.error || new Error("Failed to list local media."));
  });
}

export async function deleteLocalMedia(
  id: string,
  options?: { projectId?: string; emitEvent?: boolean },
): Promise<void> {
  if (!id) return;
  if (isIndexedDbAvailable()) {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Failed to delete local media."));
    });
  }
  objectUrlCache.delete(id);
  if (options?.emitEvent !== false && options?.projectId) {
    emitLocalMediaUpdated(options.projectId);
  }
}
