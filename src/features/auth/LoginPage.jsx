import { useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Card from "../../components/ui/Card";

function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function handleLogin(event) {
    event.preventDefault();

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      alert(error.message);
      return;
    }

    window.location.href = "/dashboard";
  }

  return (
    <div className="auth-page">
      <Card className="auth-card">
        <p className="eyebrow">GaitWay Internal</p>
        <h1>Sign in</h1>
        <p className="muted">
          Access the internal attendance and grant reporting system.
        </p>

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

          <Button type="submit" className="full-width">
            Sign In
          </Button>
        </form>
      </Card>
    </div>
  );
}

export default LoginPage;