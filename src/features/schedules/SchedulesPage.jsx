import { Link } from "react-router-dom";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";

function SchedulesPage() {
  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Operations</p>
          <h2>Schedules</h2>
        </div>

        <Link to="/schedules/new">
          <Button>Create Schedule</Button>
        </Link>
      </div>

      <Card>
        <p className="muted">
          Schedules will include main shifts, assigned participants, assigned
          staff, and internal service category blocks.
        </p>
      </Card>
    </div>
  );
}

export default SchedulesPage;