import Card from "../../components/ui/Card";

function AttendancePage() {
  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Tracking</p>
          <h2>Attendance</h2>
        </div>
      </div>

      <Card>
        <p className="muted">
          Attendance records will show present, absent, make-up shifts, clock
          times, happy scores, and staff corrections.
        </p>
      </Card>
    </div>
  );
}

export default AttendancePage;