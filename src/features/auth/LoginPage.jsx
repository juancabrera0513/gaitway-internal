import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../context/useAuth";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Card from "../../components/ui/Card";

function LoginPage() {
  const { isAuthenticated, loading, canAccessInternal, canAccessKiosk } =
    useAuth();
  const location = useLocation();

  const from = location.state?.from?.pathname || "/dashboard";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Sign In | GaitWay Internal";
  }, []);

  async function handleLogin(event) {
    event.preventDefault();

    setFormError("");
    setSubmitting(true);

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      setFormError(error.message);
      setSubmitting(false);
      return;
    }

    if (!data.session) {
      setFormError("Login succeeded, but no session was returned.");
      setSubmitting(false);
      return;
    }

    window.location.href = from;
  }

  if (!loading && isAuthenticated) {
    if (canAccessInternal) {
      return <Navigate to={from} replace />;
    }

    if (canAccessKiosk) {
      return <Navigate to="/kiosk" replace />;
    }

    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="auth-page">
      <Card className="auth-card">
        <div className="auth-brand">
<div className="auth-logo auth-logo--image">
  <img src="/gaitway-logo.png" alt="GaitWay logo" />
</div>          <div>
            <p className="eyebrow">GaitWay Internal</p>
            <h1>Sign in</h1>
          </div>
        </div>

        <p className="muted">
          Access the internal attendance, scheduling, and reporting system.
        </p>

        {formError && <div className="form-error">{formError}</div>}

        <form onSubmit={handleLogin} className="auth-form">
          <Input
            id="email"
            label="Email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />

          <Input
            id="password"
            label="Password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />

          <div className="auth-form-row">
            <Link to="/forgot-password">Forgot your password?</Link>
          </div>

          <Button type="submit" disabled={submitting}>
            {submitting ? "Signing in..." : "Sign in"}
          </Button>
        </form>
      </Card>
    </div>
  );
}

export default LoginPage;
