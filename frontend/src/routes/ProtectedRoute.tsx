import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "@/features/auth/auth-context";
import AppLoadingScreen from "@/components/feedback/AppLoadingScreen";

interface ProtectedRouteProps {
  allowedRoles?: string[];
}

export default function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
  const { user, isLoading, hasCompletedInitialAuthentication } = useAuth();

  if (isLoading && !hasCompletedInitialAuthentication) {
    return <AppLoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.userType)) {
    if (user.userType === "admin" || user.userType === "superAdmin") {
      return <Navigate to="/admin" replace />;
    }

    if (user.userType === "supervisor") {
      return <Navigate to="/supervisor" replace />;
    }

    if (user.userType === "employee") {
      return <Navigate to="/employee" replace />;
    }

    if (user.userType === "customer") {
      return <Navigate to="/customer" replace />;
    }

    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}
