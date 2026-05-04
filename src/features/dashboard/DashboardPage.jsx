import Card from "../../components/ui/Card";

function DashboardPage() {
  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Overview</p>
          <h2>Dashboard</h2>
        </div>
      </div>

      <div className="stats-grid">
        <Card>
          <p className="stat__label">Today’s Scheduled Participants</p>
          <h3 className="stat__value">0</h3>
        </Card>

        <Card>
          <p className="stat__label">Clocked In</p>
          <h3 className="stat__value">0</h3>
        </Card>

        <Card>
          <p className="stat__label">Absences</p>
          <h3 className="stat__value">0</h3>
        </Card>

        <Card>
          <p className="stat__label">Make-Up Shifts</p>
          <h3 className="stat__value">0</h3>
        </Card>
      </div>

      <Card>
        <h3>Today’s Operations</h3>
        <p className="muted">
          This dashboard will show today’s schedule, active clock-ins, alerts,
          absences, and grant reporting summaries.
        </p>
      </Card>
    </div>
  );
}

export default DashboardPage;