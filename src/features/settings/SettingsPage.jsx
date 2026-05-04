import Card from "../../components/ui/Card";

function SettingsPage() {
  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">System</p>
          <h2>Settings</h2>
        </div>
      </div>

      <Card>
        <p className="muted">
          Settings will include roles, service categories, lesson topics,
          programs, staff members, and export preferences.
        </p>
      </Card>
    </div>
  );
}

export default SettingsPage;