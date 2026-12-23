"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  CURRENCY_STORAGE_KEY,
  DEFAULT_CURRENCY,
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  type Currency,
  type Locale,
} from "@/lib/i18n";

interface LocaleCurrencyContextValue {
  locale: Locale;
  currency: Currency;
  hydrated: boolean;
  setLocale: (next: Locale) => void;
  setCurrency: (next: Currency) => void;
  toggleLocale: () => void;
  toggleCurrency: () => void;
}

const LocaleCurrencyContext = createContext<LocaleCurrencyContextValue>({
  locale: DEFAULT_LOCALE,
  currency: DEFAULT_CURRENCY,
  hydrated: false,
  setLocale: () => {},
  setCurrency: () => {},
  toggleLocale: () => {},
  toggleCurrency: () => {},
});

export function LocaleCurrencyProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  // Always default to vi/VND on SSR and initial client render to avoid hydration mismatch
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);
  const [currency, setCurrencyState] = useState<Currency>(DEFAULT_CURRENCY);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const savedLocale = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (savedLocale === "vi" || savedLocale === "en") {
        setLocaleState(savedLocale);
        document.documentElement.lang = savedLocale;
      }
      const savedCurrency = window.localStorage.getItem(CURRENCY_STORAGE_KEY);
      if (savedCurrency === "VND" || savedCurrency === "USD") {
        setCurrencyState(savedCurrency);
      }
    } catch {
      // ignore storage errors
    } finally {
      setHydrated(true);
    }
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
      document.documentElement.lang = next;
    } catch {
      // ignore
    }
  }, []);

  const setCurrency = useCallback((next: Currency) => {
    setCurrencyState(next);
    try {
      window.localStorage.setItem(CURRENCY_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(locale === "vi" ? "en" : "vi");
  }, [locale, setLocale]);

  const toggleCurrency = useCallback(() => {
    setCurrency(currency === "VND" ? "USD" : "VND");
  }, [currency, setCurrency]);

  const value = useMemo(
    () => ({
      locale,
      currency,
      hydrated,
      setLocale,
      setCurrency,
      toggleLocale,
      toggleCurrency,
    }),
    [locale, currency, hydrated, setLocale, setCurrency, toggleLocale, toggleCurrency],
  );

  return (
    <LocaleCurrencyContext.Provider value={value}>
      {children}
    </LocaleCurrencyContext.Provider>
  );
}

export function useLocaleCurrency() {
  return useContext(LocaleCurrencyContext);
}
