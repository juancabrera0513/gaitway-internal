import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Card from "../../components/ui/Card";

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Reset Password | GaitWay Internal";
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();

    setFormMessage("");
    setFormError("");
    setSubmitting(true);

    const appUrl = import.meta.env.VITE_APP_URL || window.location.origin;

    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${appUrl}/reset-password`,
    });

    setSubmitting(false);

    if (error) {
      const rateLimitReached =
        error.status === 429 ||
        error.message?.toLowerCase().includes("rate limit");

      setFormError(
        rateLimitReached
          ? "We’re unable to send another email right now. Please try again in about one hour."
          : "We couldn’t send the reset email. Please try again later."
      );
      return;
    }

    setFormMessage(
      "If an account exists for that email, a password reset link has been sent."
    );
  }

  return (
    <div className="auth-page">
      <Card className="auth-card">
        <div className="auth-brand">
<div className="auth-logo auth-logo--image">
  <img src="/gaitway-logo.png" alt="GaitWay logo" />
</div>          <div>
            <p className="eyebrow">GaitWay Internal</p>
            <h1>Reset password</h1>
          </div>
        </div>

        <p className="muted">
          Enter your email address and we will send you a secure link to reset
          your password.
        </p>

        {formError && <div className="form-error">{formError}</div>}
        {formMessage && <div className="form-success">{formMessage}</div>}

        <form onSubmit={handleSubmit} className="auth-form">
          <Input
            id="reset-email"
            label="Email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />

          <Button type="submit" disabled={submitting}>
            {submitting ? "Sending..." : "Send reset link"}
          </Button>
        </form>

        <div className="auth-footer-link">
          <Link to="/login">Back to sign in</Link>
        </div>
      </Card>
    </div>
  );
}

export default ForgotPasswordPage;
