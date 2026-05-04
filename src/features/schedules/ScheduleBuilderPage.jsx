import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";

function ScheduleBuilderPage() {
  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Schedule Builder</p>
          <h2>Create Schedule</h2>
        </div>
      </div>

      <Card>
        <div className="form-grid">
          <Input id="date" label="Date" type="date" />

          <Select id="program" label="Program">
            <option value="">Select program</option>
            <option value="dm">DM</option>
            <option value="dca">DCA</option>
          </Select>

          <Input id="start-time" label="Start Time" type="time" />
          <Input id="end-time" label="End Time" type="time" />

          <Select id="main-session" label="Main Session">
            <option value="">Select session</option>
            <option value="ranch_session">Ranch Session</option>
            <option value="horse_session">Horse Session</option>
            <option value="support_group">Support Group</option>
          </Select>

          <Input id="coach" label="Coach / Staff Lead" placeholder="John Doe" />
        </div>

        <div className="section-divider"></div>

        <h3>Service Blocks</h3>
        <p className="muted">
          Example: 4:00 PM - 5:00 PM Support Group, 5:00 PM - 6:00 PM Horse
          Session, 6:00 PM - 8:00 PM Ranch Session.
        </p>

        <Button variant="secondary">Add Service Block</Button>

        <div className="section-divider"></div>

        <Button>Create Schedule</Button>
      </Card>
    </div>
  );
}

export default ScheduleBuilderPage;