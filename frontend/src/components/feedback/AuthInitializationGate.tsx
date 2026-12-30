import type { ReactNode } from "react";
import { useAuth } from "@/features/auth/auth-context";
import AppLoadingScreen from "./AppLoadingScreen";

export default function AuthInitializationGate({
  children,
}: {
  children: ReactNode;
}) {
  const { isLoading, hasCompletedInitialAuthentication } = useAuth();

  if (isLoading && !hasCompletedInitialAuthentication) {
    return <AppLoadingScreen />;
  }

  return children;
}
