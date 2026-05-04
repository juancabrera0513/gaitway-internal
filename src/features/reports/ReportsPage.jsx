import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";

function ReportsPage() {
  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Grant Reporting</p>
          <h2>Reports</h2>
        </div>

        <Button>Export Excel</Button>
      </div>

      <Card>
        <div className="form-grid">
          <Input id="start-date" label="Start Date" type="date" />
          <Input id="end-date" label="End Date" type="date" />

          <Select id="program" label="Program">
            <option value="">All programs</option>
            <option value="dm">DM</option>
            <option value="dca">DCA</option>
          </Select>

          <Select id="category" label="Service Category">
            <option value="">All categories</option>
            <option value="ranch_session">Ranch Session</option>
            <option value="horse_session">Horse Session</option>
            <option value="support_group">Support Group</option>
          </Select>
        </div>
      </Card>

      <Card>
        <h3>Grant Report Preview</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Client ID</th>
                <th>Age</th>
                <th>Zip Code</th>
                <th>Date of Lesson</th>
                <th>Lesson Name or Topic</th>
                <th>Details of Lesson</th>
                <th>GaitWay Mentor/Coach</th>
                <th>Lesson Hours</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan="8" className="empty-cell">
                  No report data yet.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

export default ReportsPage;