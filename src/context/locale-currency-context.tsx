"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { usePathname } from "next/navigation";
import {
  CURRENCY_STORAGE_KEY,
  DEFAULT_CURRENCY,
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  type Currency,
  type Locale,
} from "@/lib/i18n";
import { classifyRouteLocale } from "@/lib/i18n-routes";

export interface LocaleCurrencySnapshot {
  readonly locale: Locale;
  readonly currency: Currency;
  readonly hydrated: boolean;
}

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface LocaleCurrencyStoreDeps {
  getLocalStorage?: () => StorageLike | null;
  getSessionStorage?: () => StorageLike | null;
}

interface LocaleCurrencyContextValue extends LocaleCurrencySnapshot {
  setLocale: (next: Locale) => void;
  setCurrency: (next: Currency) => void;
  toggleLocale: () => void;
  toggleCurrency: () => void;
}

const SERVER_SNAPSHOT: LocaleCurrencySnapshot = Object.freeze({
  locale: DEFAULT_LOCALE,
  currency: DEFAULT_CURRENCY,
  hydrated: false,
});

function parseLocale(raw: string | null | undefined): Locale | null {
  return raw === "vi" || raw === "en" ? raw : null;
}

function parseCurrency(raw: string | null | undefined): Currency | null {
  return raw === "VND" || raw === "USD" ? raw : null;
}

function defaultGetLocalStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function defaultGetSessionStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function safeReadKey(storage: StorageLike | null, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteKey(storage: StorageLike | null, key: string, value: string): void {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

export function createLocaleCurrencyStore(deps?: LocaleCurrencyStoreDeps) {
  const getLocal = deps?.getLocalStorage ?? defaultGetLocalStorage;
  const getSession = deps?.getSessionStorage ?? defaultGetSessionStorage;

  let snapshot: LocaleCurrencySnapshot = SERVER_SNAPSHOT;
  let initialized = false;
  const listeners = new Set<() => void>();

  const readStoredValues = (): { locale: Locale; currency: Currency } => {
    const local = getLocal();
    const session = getSession();

    const locale =
      parseLocale(safeReadKey(local, LOCALE_STORAGE_KEY)) ??
      parseLocale(safeReadKey(session, LOCALE_STORAGE_KEY)) ??
      DEFAULT_LOCALE;

    const currency =
      parseCurrency(safeReadKey(local, CURRENCY_STORAGE_KEY)) ??
      parseCurrency(safeReadKey(session, CURRENCY_STORAGE_KEY)) ??
      DEFAULT_CURRENCY;

    return { locale, currency };
  };

  const emit = () => {
    listeners.forEach((listener) => {
      listener();
    });
  };

  const ensureInitialized = () => {
    if (initialized) return;
    if (!deps && typeof window === "undefined") return;
    initialized = true;
    const { locale, currency } = readStoredValues();
    snapshot = Object.freeze({ locale, currency, hydrated: true });
  };

  const getServerSnapshot = (): LocaleCurrencySnapshot => SERVER_SNAPSHOT;

  const getSnapshot = (): LocaleCurrencySnapshot => {
    ensureInitialized();
    return snapshot;
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const persist = (key: string, value: string) => {
    safeWriteKey(getLocal(), key, value);
    safeWriteKey(getSession(), key, value);
  };

  const setLocale = (next: Locale) => {
    const valid = parseLocale(next);
    if (!valid) return;
    ensureInitialized();
    persist(LOCALE_STORAGE_KEY, valid);
    if (snapshot.locale === valid && snapshot.hydrated) return;
    snapshot = Object.freeze({
      locale: valid,
      currency: snapshot.currency,
      hydrated: true,
    });
    emit();
  };

  const setCurrency = (next: Currency) => {
    const valid = parseCurrency(next);
    if (!valid) return;
    ensureInitialized();
    persist(CURRENCY_STORAGE_KEY, valid);
    if (snapshot.currency === valid && snapshot.hydrated) return;
    snapshot = Object.freeze({
      locale: snapshot.locale,
      currency: valid,
      hydrated: true,
    });
    emit();
  };

  const toggleLocale = () => {
    const current = getSnapshot();
    setLocale(current.locale === "vi" ? "en" : "vi");
  };

  const toggleCurrency = () => {
    const current = getSnapshot();
    setCurrency(current.currency === "VND" ? "USD" : "VND");
  };

  const syncFromStorage = () => {
    if (!deps && typeof window === "undefined") return;
    initialized = true;
    const { locale, currency } = readStoredValues();
    if (
      snapshot.hydrated &&
      snapshot.locale === locale &&
      snapshot.currency === currency
    ) {
      return;
    }
    snapshot = Object.freeze({ locale, currency, hydrated: true });
    emit();
  };

  return {
    getSnapshot,
    getServerSnapshot,
    subscribe,
    setLocale,
    setCurrency,
    toggleLocale,
    toggleCurrency,
    syncFromStorage,
  };
}

const sharedStore = createLocaleCurrencyStore();

type LocaleCurrencyActions = Pick<
  LocaleCurrencyContextValue,
  "setLocale" | "setCurrency" | "toggleLocale" | "toggleCurrency"
>;

const DEFAULT_ACTIONS: LocaleCurrencyActions = Object.freeze({
  setLocale: sharedStore.setLocale,
  setCurrency: sharedStore.setCurrency,
  toggleLocale: sharedStore.toggleLocale,
  toggleCurrency: sharedStore.toggleCurrency,
});

const LocaleCurrencyActionsContext =
  createContext<LocaleCurrencyActions>(DEFAULT_ACTIONS);

interface LocaleCurrencyRouteState {
  routeLocale: Locale;
  lockedLocale: Locale | null;
}

const LocaleCurrencyRouteContext =
  createContext<LocaleCurrencyRouteState | null>(null);

export function LocaleCurrencyProvider({
  children,
  routeLocale = DEFAULT_LOCALE,
}: {
  children: React.ReactNode;
  routeLocale?: Locale;
}) {
  const pathname = usePathname();
  const snapshot = useSyncExternalStore(
    sharedStore.subscribe,
    sharedStore.getSnapshot,
    sharedStore.getServerSnapshot,
  );

  const routeClass = pathname
    ? classifyRouteLocale(pathname)
    : routeLocale === "en"
      ? "en"
      : "vi_seo";

  const lockedLocale: Locale | null =
    routeClass === "en" ? "en" : routeClass === "vi_seo" ? "vi" : null;

  const effectiveLocale: Locale =
    lockedLocale ?? (snapshot.hydrated ? snapshot.locale : routeLocale);

  const routeState = useMemo<LocaleCurrencyRouteState>(
    () => ({
      routeLocale,
      lockedLocale,
    }),
    [routeLocale, lockedLocale],
  );

  const actions = useMemo<LocaleCurrencyActions>(
    () => ({
      setLocale: sharedStore.setLocale,
      setCurrency: sharedStore.setCurrency,
      toggleLocale: () => {
        const current =
          lockedLocale ??
          (sharedStore.getSnapshot().hydrated
            ? sharedStore.getSnapshot().locale
            : routeLocale);
        sharedStore.setLocale(current === "vi" ? "en" : "vi");
      },
      toggleCurrency: sharedStore.toggleCurrency,
    }),
    [lockedLocale, routeLocale],
  );

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = effectiveLocale;
    }
  }, [effectiveLocale]);

  useEffect(() => {
    if (routeClass === "unlocalized") {
      sharedStore.syncFromStorage();
    }
  }, [routeClass]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === LOCALE_STORAGE_KEY ||
        event.key === CURRENCY_STORAGE_KEY
      ) {
        sharedStore.syncFromStorage();
      }
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        sharedStore.syncFromStorage();
      }
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  return (
    <LocaleCurrencyRouteContext.Provider value={routeState}>
      <LocaleCurrencyActionsContext.Provider value={actions}>
        {children}
      </LocaleCurrencyActionsContext.Provider>
    </LocaleCurrencyRouteContext.Provider>
  );
}

/**
 * Reads locale/currency via `useSyncExternalStore` directly at each consumer so
 * selectively-hydrated `<Suspense>` boundaries (e.g. SearchSidebar, FilterControls)
 * always receive `getServerSnapshot` during their own hydration pass even after
 * the root shell has switched to persisted localStorage preferences.
 */
export function useLocaleCurrency(): LocaleCurrencyContextValue {
  const snapshot = useSyncExternalStore(
    sharedStore.subscribe,
    sharedStore.getSnapshot,
    sharedStore.getServerSnapshot,
  );
  const actions = useContext(LocaleCurrencyActionsContext);
  const routeState = useContext(LocaleCurrencyRouteContext);

  const effectiveLocale: Locale = routeState
    ? (routeState.lockedLocale ??
      (snapshot.hydrated ? snapshot.locale : routeState.routeLocale))
    : snapshot.locale;

  return useMemo<LocaleCurrencyContextValue>(
    () => ({
      locale: effectiveLocale,
      currency: snapshot.currency,
      hydrated: snapshot.hydrated,
      setLocale: actions.setLocale,
      setCurrency: actions.setCurrency,
      toggleLocale: actions.toggleLocale,
      toggleCurrency: actions.toggleCurrency,
    }),
    [effectiveLocale, snapshot.currency, snapshot.hydrated, actions],
  );
}
