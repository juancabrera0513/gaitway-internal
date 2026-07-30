import { useEffect, useState } from "react";
import { RefreshCcw, ShieldCheck, UserPlus } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Badge from "../../components/ui/Badge";

const emptyInviteForm = {
  full_name: "",
  email: "",
};

function UserAccessPanel() {
  const [users, setUsers] = useState([]);
  const [inviteForm, setInviteForm] = useState(emptyInviteForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    loadUsers();
    // The initial user list should load once when this restricted panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function callUserManagement(action, payload = {}) {
    const { data, error } = await supabase.functions.invoke(
      "manage-system-users",
      {
        body: {
          action,
          ...payload,
        },
      }
    );

    if (error) {
      let message = error.message;

      try {
        const responseBody = await error.context?.json();
        message = responseBody?.error || message;
      } catch {
        // Use the original function error when no JSON response is available.
      }

      throw new Error(message);
    }

    if (!data?.success) {
      throw new Error(data?.error || "The user access request failed.");
    }

    return data;
  }

  async function loadUsers() {
    setLoading(true);

    try {
      const data = await callUserManagement("list");
      setUsers(data.users || []);
    } catch (error) {
      console.error("Error loading system users:", error);
      alert(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function inviteUser(event) {
    event.preventDefault();

    const fullName = inviteForm.full_name.trim();
    const email = inviteForm.email.trim().toLowerCase();

    if (!fullName || !email) {
      alert("Full name and email are required.");
      return;
    }

    const confirmed = window.confirm(
      `Send a GaitWay login invitation to ${email}?`
    );

    if (!confirmed) return;

    setSaving(true);
    setStatusMessage("");

    try {
      await callUserManagement("invite", {
        fullName,
        email,
        redirectTo: `${
          import.meta.env.VITE_APP_URL || window.location.origin
        }/reset-password`,
      });

      setInviteForm(emptyInviteForm);
      setStatusMessage(`Invitation sent to ${email}.`);
      await loadUsers();
    } catch (error) {
      console.error("Error inviting system user:", error);
      const rateLimitReached = error.message
        ?.toLowerCase()
        .includes("rate limit");

      alert(
        rateLimitReached
          ? "We’re unable to send another email right now. Please try again in about one hour."
          : error.message
      );
    } finally {
      setSaving(false);
    }
  }

  async function changeAccess(user, nextActive) {
    const actionLabel = nextActive ? "restore" : "revoke";
    const confirmed = window.confirm(
      `${
        nextActive ? "Restore" : "Revoke"
      } system access for ${user.email}?`
    );

    if (!confirmed) return;

    setSaving(true);
    setStatusMessage("");

    try {
      await callUserManagement("set-access", {
        userId: user.id,
        isActive: nextActive,
      });

      setStatusMessage(
        `Access ${nextActive ? "restored for" : "revoked for"} ${user.email}.`
      );
      await loadUsers();
    } catch (error) {
      console.error(`Error ${actionLabel}ing system access:`, error);
      alert(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Card>
        <div className="card-header">
          <div>
            <p className="eyebrow">Restricted Access</p>
            <h3>Invite System User</h3>
            <p className="muted">
              Send a secure invitation that lets a staff member create their
              password and sign in.
            </p>
          </div>
          <ShieldCheck size={28} />
        </div>

        <form onSubmit={inviteUser}>
          <div className="form-grid">
            <Input
              id="system-user-name"
              label="Full Name"
              value={inviteForm.full_name}
              onChange={(event) =>
                setInviteForm((current) => ({
                  ...current,
                  full_name: event.target.value,
                }))
              }
              placeholder="Staff member name"
              required
            />

            <Input
              id="system-user-email"
              label="Email"
              type="email"
              value={inviteForm.email}
              onChange={(event) =>
                setInviteForm((current) => ({
                  ...current,
                  email: event.target.value,
                }))
              }
              placeholder="name@example.com"
              required
            />
          </div>

          <div className="form-actions">
            <Button type="submit" disabled={saving}>
              <UserPlus size={17} />
              {saving ? "Sending..." : "Send Login Invitation"}
            </Button>
          </div>
        </form>

        {statusMessage && <p className="success-message">{statusMessage}</p>}
      </Card>

      <Card>
        <div className="card-header">
          <div>
            <h3>System Users</h3>
            <p className="muted">
              Revoke or restore login access without deleting historical data.
            </p>
          </div>

          <Button variant="secondary" onClick={loadUsers} disabled={loading}>
            <RefreshCcw size={17} />
            {loading ? "Loading..." : "Refresh"}
          </Button>
        </div>

        <div className="settings-list">
          {!loading && users.length === 0 && (
            <div className="empty-state">
              <p>No system users found.</p>
            </div>
          )}

          {users.map((user) => (
            <div key={user.id} className="settings-list-card">
              <div>
                <strong>{user.fullName || user.email}</strong>
                <div className="settings-list-meta">
                  <span>{user.email}</span>
                </div>
              </div>

              <div className="settings-list-actions">
                <Badge variant={user.isActive ? "success" : "warning"}>
                  {user.isActive ? "Access Active" : "Access Revoked"}
                </Badge>

                {user.isAccessManager ? (
                  <Badge variant="default">Protected Manager</Badge>
                ) : user.isActive ? (
                  <Button
                    variant="ghost"
                    onClick={() => changeAccess(user, false)}
                    disabled={saving}
                  >
                    Revoke Access
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => changeAccess(user, true)}
                    disabled={saving}
                  >
                    Restore Access
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

export default UserAccessPanel;
