"use client";

import { createContext, useContext } from "react";

export const SearchSidebarHideContext = createContext<(() => void) | null>(null);

export function useSearchSidebarHide(): (() => void) | null {
  return useContext(SearchSidebarHideContext);
}
