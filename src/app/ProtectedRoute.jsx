import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

function ProtectedRoute() {
  const { loading, isAuthenticated, profile } = useAuth();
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

  return <Outlet />;
}

export default ProtectedRoute;