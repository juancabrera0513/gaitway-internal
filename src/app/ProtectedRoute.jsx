import { Navigate, Outlet, useLocation } from "react-router-dom";
import Button from "../components/ui/Button";
import { useAuth } from "../context/useAuth";

function ProtectedRoute({ access = "internal" }) {
  const {
    loading,
    isAuthenticated,
    profile,
    canAccessInternal,
    canAccessKiosk,
    isKioskUser,
  } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="loading-card">
          <div className="loading-spinner"></div>
          <p>Loading GaitWay Internal System...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (profile?.is_active === false) {
    return (
      <div className="loading-screen">
        <div className="loading-card">
          <h1>Account inactive</h1>
          <p className="muted">
            Your account is inactive. Please contact an administrator.
          </p>
        </div>
      </div>
    );
  }

  if (access === "kiosk") {
    if (!canAccessKiosk) {
      return <AccessDenied />;
    }

    return <Outlet />;
  }

  if (!canAccessInternal) {
    if (isKioskUser) {
      return <Navigate to="/kiosk" replace />;
    }

    return <AccessDenied />;
  }

  return <Outlet />;
}

function AccessDenied() {
  const { signOut } = useAuth();

  return (
    <div className="loading-screen">
      <div className="loading-card">
        <h1>Access restricted</h1>
        <p className="muted">
          This account does not have permission to access this area.
        </p>
        <Button type="button" onClick={signOut}>
          Sign out
        </Button>
      </div>
    </div>
  );
}

export default ProtectedRoute;
