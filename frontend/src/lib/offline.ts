import type { Draft } from '../api/client';
import type { Data, GroupBill, ID, Transaction } from './types';

const CACHE_KEY = 'finmate_cached_data_v1';
const OUTBOX_KEY = 'finmate_sync_outbox_v1';

export type OutboxItem =
  | {
      id: string;
      kind: 'transaction';
      payload: Draft<Transaction>;
      idempotencyKey: string;
      createdAt: string;
    }
  | {
      id: string;
      kind: 'group_bill';
      groupId: ID;
      payload: Draft<GroupBill>;
      idempotencyKey: string;
      createdAt: string;
    };

export function saveCachedData(data: Data): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
  } catch {
    /* ignore quota errors */
  }
}

export function loadCachedData(): Data | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Data) : null;
  } catch {
    return null;
  }
}

export function clearOfflineCache(): void {
  try {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(OUTBOX_KEY);
  } catch {
    /* ignore */
  }
}

export function loadOutbox(): OutboxItem[] {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    return raw ? (JSON.parse(raw) as OutboxItem[]) : [];
  } catch {
    return [];
  }
}

export function saveOutbox(items: OutboxItem[]): void {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  } catch {
    /* ignore */
  }
}

export function enqueueOutbox(item: OutboxItem): OutboxItem[] {
  const next = [...loadOutbox(), item];
  saveOutbox(next);
  return next;
}
