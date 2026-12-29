'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { DEFAULT_SETTINGS, SETTINGS_KEY, type AdvisorSettings } from './advisor';
import { parsePositions, STORAGE_KEY, type Position } from './portfolio';

interface FeedState<T> {
  url: string;
  data: T | null;
  error: string | null;
  lastUpdated: Date | null;
}

const RETRY_MS = 30_000;

/**
 * Polls `url` every `interval` ms. On failure the last good data stays on
 * screen but `error` is set, so the UI can say the numbers are stale rather
 * than pass them off as live. A JSON body with sourceOk: false or an error
 * field counts as data (shown) plus an error (flagged).
 */
export function useFeed<T>(url: string | null, interval = 120_000) {
  const [state, setState] = useState<FeedState<T> | null>(null);

  const load = useCallback(
    async (isCurrent: () => boolean = () => true): Promise<boolean> => {
      if (!url) return true;
      try {
        const res = await fetch(url, { cache: 'no-store' });
        const json = (await res.json().catch(() => null)) as (T & { error?: string; sourceOk?: boolean }) | null;
        if (!isCurrent()) return true;
        if (!json) throw new Error(`HTTP ${res.status}`);
        const softError = json.error ?? (json.sourceOk === false ? 'Source incomplete' : null);
        if (!res.ok) throw new Error(softError ?? `HTTP ${res.status}`);
        setState({ url, data: json, error: softError, lastUpdated: new Date() });
        return true;
      } catch (err) {
        if (!isCurrent()) return false;
        const error = err instanceof Error ? err.message : 'Failed to fetch';
        setState(prev => (prev?.url === url ? { ...prev, error } : { url, data: null, error, lastUpdated: null }));
        return false;
      }
    },
    [url],
  );

  useEffect(() => {
    if (!url) return;
    let active = true;
    let id: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const ok = await load(() => active);
      if (active) id = setTimeout(poll, ok ? interval : Math.min(interval, RETRY_MS));
    };
    poll();
    return () => {
      active = false;
      clearTimeout(id);
    };
  }, [load, interval, url]);

  const current = state?.url === url ? state : null;
  return {
    data: current?.data ?? null,
    loading: url !== null && current === null,
    error: current?.error ?? null,
    lastUpdated: current?.lastUpdated ?? null,
    reload: () => load(),
  };
}

// ---- Portfolio store (localStorage, shared by every component and tab) ----

const listeners = new Set<() => void>();
let cacheRaw: string | null | undefined;
let cache: Position[] = [];

function read(): Position[] {
  const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(STORAGE_KEY);
  if (raw !== cacheRaw) {
    cacheRaw = raw;
    cache = parsePositions(raw);
  }
  return cache;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) fn();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

function write(next: Position[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  listeners.forEach(fn => fn());
}

const EMPTY: Position[] = [];

export function usePortfolio() {
  const positions = useSyncExternalStore(subscribe, read, () => EMPTY);
  return {
    positions,
    /** openedAt defaults to now; pass it to back-date a position placed earlier. */
    add: (p: Omit<Position, 'id' | 'openedAt'> & { openedAt?: string }) =>
      write([...read(), { ...p, id: crypto.randomUUID(), openedAt: p.openedAt ?? new Date().toISOString() }]),
    remove: (id: string) => write(read().filter(p => p.id !== id)),
    update: (id: string, fn: (p: Position) => Position) => write(read().map(p => (p.id === id ? fn(p) : p))),
    replaceAll: (next: Position[]) => write(next),
  };
}

/** The current time, refreshed every `ms`, so relative times ("closes in 3h") stay true. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

// ---- Focus list (starred markets, localStorage) ----

export interface FocusItem {
  marketId: string;
  eventId: string;
  label: string;
  eventTitle: string;
  addedAt: string;
}

export const FOCUS_KEY = 'polywatch-focus-v1';
const focusListeners = new Set<() => void>();
let focusRaw: string | null | undefined;
let focusCache: FocusItem[] = [];
const NO_FOCUS: FocusItem[] = [];

function readFocus(): FocusItem[] {
  const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(FOCUS_KEY);
  if (raw !== focusRaw) {
    focusRaw = raw;
    try {
      const v = JSON.parse(raw ?? '[]');
      focusCache = Array.isArray(v) ? v.filter(x => x && typeof x.marketId === 'string' && /^\d+$/.test(x.marketId)) : [];
    } catch {
      focusCache = [];
    }
  }
  return focusCache;
}

function subscribeFocus(fn: () => void) {
  focusListeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === FOCUS_KEY) fn();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    focusListeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

/** Markets you starred: they lead the Markets page and drive news alerts. */
export function useFocus() {
  const items = useSyncExternalStore(subscribeFocus, readFocus, () => NO_FOCUS);
  const write = (next: FocusItem[]) => {
    window.localStorage.setItem(FOCUS_KEY, JSON.stringify(next));
    focusListeners.forEach(fn => fn());
  };
  return {
    items,
    has: (marketId: string) => items.some(i => i.marketId === marketId),
    toggle: (item: Omit<FocusItem, 'addedAt'>) => {
      const cur = readFocus();
      write(cur.some(i => i.marketId === item.marketId) ? cur.filter(i => i.marketId !== item.marketId) : [...cur, { ...item, addedAt: new Date().toISOString() }]);
    },
  };
}

/** Top picks last shown per band, so the next view keeps them unless they clearly fail, and says what changed. */
export interface PickChange {
  marketId: string;
  label: string;
  reason?: string;
}
export interface PickMemory {
  ids: string[];
  labels: Record<string, string>;
  at: string;
  /** The last change to this band's picks, kept until the next one. */
  change?: { at: string; added: PickChange[]; dropped: PickChange[] };
}
type PickStore = Record<string, PickMemory>;

export const PICKS_KEY = 'polywatch-picks-v1';
const pickListeners = new Set<() => void>();
let picksRaw: string | null | undefined;
let picksCache: PickStore = {};
const NO_PICKS: PickStore = {};

function readPicks(): PickStore {
  const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(PICKS_KEY);
  if (raw !== picksRaw) {
    picksRaw = raw;
    try {
      const v = JSON.parse(raw ?? '{}');
      picksCache = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch {
      picksCache = {};
    }
  }
  return picksCache;
}

function subscribePicks(fn: () => void) {
  pickListeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === PICKS_KEY) fn();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    pickListeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

export function usePickMemory(band: string) {
  const store = useSyncExternalStore(subscribePicks, readPicks, () => NO_PICKS);
  const memory: PickMemory | undefined = Array.isArray(store[band]?.ids) ? store[band] : undefined;
  const save = useCallback(
    (next: PickMemory) => {
      window.localStorage.setItem(PICKS_KEY, JSON.stringify({ ...readPicks(), [band]: next }));
      pickListeners.forEach(fn => fn());
    },
    [band],
  );
  return { memory, save };
}

// ---- Advisor settings (principal, currency, rate; localStorage) ----

const advisorListeners = new Set<() => void>();
let advisorRaw: string | null | undefined;
let advisorCache: AdvisorSettings = DEFAULT_SETTINGS;

function readAdvisor(): AdvisorSettings {
  const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(SETTINGS_KEY);
  if (raw !== advisorRaw) {
    advisorRaw = raw;
    try {
      const v = JSON.parse(raw ?? 'null');
      advisorCache =
        v && Number(v.principal) > 0 && Number(v.kesPerUsd) > 0 && (v.currency === 'KES' || v.currency === 'USD')
          ? { principal: Number(v.principal), currency: v.currency, kesPerUsd: Number(v.kesPerUsd) }
          : DEFAULT_SETTINGS;
    } catch {
      advisorCache = DEFAULT_SETTINGS;
    }
  }
  return advisorCache;
}

function subscribeAdvisor(fn: () => void) {
  advisorListeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SETTINGS_KEY) fn();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    advisorListeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

/** The owner's principal, currency and rate, kept in this browser only (none until entered). */
export function useAdvisorSettings() {
  const settings = useSyncExternalStore(subscribeAdvisor, readAdvisor, () => DEFAULT_SETTINGS);
  return {
    settings,
    save: (next: AdvisorSettings) => {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      advisorListeners.forEach(fn => fn());
    },
  };
}
