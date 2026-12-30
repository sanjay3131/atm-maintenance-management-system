import { createContext, useContext } from "react";

export interface AppRouteHistoryValue {
  lastValidAppPath: string | null;
  rememberValidAppPath: (path: string) => void;
}

export const AppRouteHistoryContext =
  createContext<AppRouteHistoryValue | null>(null);

export function useAppRouteHistory() {
  const context = useContext(AppRouteHistoryContext);

  if (!context) {
    throw new Error(
      "App route history must be used inside AppRouteHistoryProvider",
    );
  }

  return context;
}

export function useLastValidAppPath() {
  return useAppRouteHistory().lastValidAppPath;
}
