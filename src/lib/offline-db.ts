"use client";

import Dexie, { type EntityTable } from "dexie";

export interface CachedBookFile {
  bookId: string;
  data: ArrayBuffer;
  cachedAt: number;
}

export interface LocalProgressRecord {
  bookId: string;
  cfi: string;
  percentage: number;
  chapter_title: string;
  spine_index: number;
  updated_at: number;
  synced: number; // 1 = synced, 0 = pending
}

class OfflineReaderDb extends Dexie {
  bookFiles!: EntityTable<CachedBookFile, "bookId">;
  localProgress!: EntityTable<LocalProgressRecord, "bookId">;

  constructor() {
    super("InkLeafOfflineDB");
    this.version(1).stores({
      bookFiles: "bookId, cachedAt",
      localProgress: "bookId, updated_at, synced",
    });
  }
}

let dbInstance: OfflineReaderDb | null = null;

function getOfflineDb(): OfflineReaderDb | null {
  if (typeof window === "undefined") return null;
  if (!dbInstance) {
    dbInstance = new OfflineReaderDb();
  }
  return dbInstance;
}

export async function getCachedEpub(bookId: string): Promise<ArrayBuffer | null> {
  const db = getOfflineDb();
  if (!db) return null;
  try {
    const rec = await db.bookFiles.get(bookId);
    return rec?.data ?? null;
  } catch {
    return null;
  }
}

export async function cacheEpub(bookId: string, data: ArrayBuffer): Promise<void> {
  const db = getOfflineDb();
  if (!db) return;
  try {
    await db.bookFiles.put({ bookId, data, cachedAt: Date.now() });
  } catch {
    // Ignore quota errors gracefully
  }
}

export async function removeCachedEpub(bookId: string): Promise<void> {
  const db = getOfflineDb();
  if (!db) return;
  try {
    await db.bookFiles.delete(bookId);
    await db.localProgress.delete(bookId);
  } catch {
    // Ignore
  }
}

export async function getLocalProgress(
  bookId: string
): Promise<LocalProgressRecord | null> {
  const db = getOfflineDb();
  if (!db) return null;
  try {
    return (await db.localProgress.get(bookId)) ?? null;
  } catch {
    return null;
  }
}

export async function saveLocalProgress(
  record: LocalProgressRecord
): Promise<void> {
  const db = getOfflineDb();
  if (!db) return;
  try {
    await db.localProgress.put(record);
  } catch {
    // Ignore
  }
}

export async function flushPendingProgress(): Promise<void> {
  const db = getOfflineDb();
  if (!db || !navigator.onLine) return;
  try {
    const pending = await db.localProgress.where("synced").equals(0).toArray();
    for (const item of pending) {
      const res = await fetch(`/api/books/${item.bookId}/progress`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cfi: item.cfi,
          percentage: item.percentage,
          chapter_title: item.chapter_title,
          spine_index: item.spine_index,
          updated_at: item.updated_at,
        }),
      });
      if (res.ok) {
        await db.localProgress.update(item.bookId, { synced: 1 });
      }
    }
  } catch {
    // Will retry on next online event
  }
}
