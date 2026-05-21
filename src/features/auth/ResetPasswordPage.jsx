import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Card from "../../components/ui/Card";

function ResetPasswordPage() {
  const navigate = useNavigate();

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Create New Password | GaitWay Internal";
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();

    setFormMessage("");
    setFormError("");

    if (password.length < 8) {
      setFormError("Password must be at least 8 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    setSubmitting(true);

    const { error } = await supabase.auth.updateUser({
      password,
    });

    setSubmitting(false);

    if (error) {
      setFormError(error.message);
      return;
    }

    setFormMessage("Your password has been updated. You can now sign in.");

    setTimeout(() => {
      navigate("/login", { replace: true });
    }, 1200);
  }

  return (
    <div className="auth-page">
      <Card className="auth-card">
        <div className="auth-brand">
<div className="auth-logo auth-logo--image">
  <img src="/gaitway-logo.png" alt="GaitWay logo" />
</div>          <div>
            <p className="eyebrow">GaitWay Internal</p>
            <h1>Create new password</h1>
          </div>
        </div>

        <p className="muted">
          Enter a new password for your account.
        </p>

        {formError && <div className="form-error">{formError}</div>}
        {formMessage && <div className="form-success">{formMessage}</div>}

        <form onSubmit={handleSubmit} className="auth-form">
          <Input
            id="new-password"
            label="New Password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />

          <Input
            id="confirm-new-password"
            label="Confirm Password"
            type="password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            required
          />

          <Button type="submit" disabled={submitting}>
            {submitting ? "Saving..." : "Update Password"}
          </Button>
        </form>

        <div className="auth-footer-link">
          <Link to="/login">Back to sign in</Link>
        </div>
      </Card>
    </div>
  );
}

export default ResetPasswordPage;