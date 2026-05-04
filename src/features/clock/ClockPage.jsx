import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";

function ClockPage() {
  return (
    <div className="clock-page">
      <Card className="clock-card">
        <p className="eyebrow">Participant Kiosk</p>
        <h2>Clock In / Clock Out</h2>
        <p className="muted">
          Select your name, confirm your code, enter your happy score, and clock
          in or out.
        </p>

        <div className="form-grid">
          <Select id="participant" label="Participant">
            <option value="">Select participant</option>
          </Select>

          <Input
            id="pin"
            label="Participant Code / PIN"
            type="password"
            placeholder="Enter code"
          />

          <Select id="happy-score" label="Happy Score">
            <option value="">Select score</option>
            {Array.from({ length: 10 }, (_, index) => (
              <option key={index + 1} value={index + 1}>
                {index + 1}
              </option>
            ))}
          </Select>
        </div>

        <div className="clock-actions">
          <Button variant="primary">Clock In</Button>
          <Button variant="secondary">Clock Out</Button>
        </div>
      </Card>
    </div>
  );
}

export default ClockPage;