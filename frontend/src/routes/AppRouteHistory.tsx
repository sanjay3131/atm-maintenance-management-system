import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Outlet, useLocation } from "react-router-dom";
import {
  AppRouteHistoryContext,
  useAppRouteHistory,
} from "./app-route-history.context";

export function AppRouteHistoryProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [lastValidAppPath, setLastValidAppPath] = useState<string | null>(null);
  const rememberValidAppPath = useCallback((path: string) => {
    setLastValidAppPath(path);
  }, []);
  const value = useMemo(
    () => ({ lastValidAppPath, rememberValidAppPath }),
    [lastValidAppPath, rememberValidAppPath],
  );

  return (
    <AppRouteHistoryContext.Provider value={value}>
      {children}
    </AppRouteHistoryContext.Provider>
  );
}

export function RememberValidAppRoute() {
  const location = useLocation();
  const rememberValidAppPath = useAppRouteHistory().rememberValidAppPath;

  useEffect(() => {
    rememberValidAppPath(location.pathname);
  }, [location.pathname, rememberValidAppPath]);

  return <Outlet />;
}
