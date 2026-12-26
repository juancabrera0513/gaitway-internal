import { useEffect, useState } from "react";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import { supabase } from "../../lib/supabaseClient";
import { loadAutomationSettings } from "../../lib/afterSchedule";

const choices = [
  ["auto_assign", "Assign extra time to the last scheduled service"],
  ["protect_overnight", "Review unexpected overnight sessions"],
  ["show_alerts", "Show overdue alerts on the dashboard and open sessions"],
];

export default function AttendanceAutomationPanel() {
  const [form, setForm] = useState(null);
  const [original, setOriginal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let stopped = false;
    loadAutomationSettings(supabase).then(({ data, error }) => {
      if (stopped) return;
      if (error) setMessage("Unable to load attendance rules. Refresh to retry.");
      else {
        setOriginal(data);
        setForm(data);
      }
    });
    return () => { stopped = true; };
  }, []);

  function change(key, value) {
    setForm({ ...form, [key]: value });
    setMessage("");
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    const { data, error } = await supabase.from("attendance_automation_settings")
      .update({ ...form, review_minutes: Number(form.review_minutes) })
      .eq("id", 1).match(original).select(Object.keys(original).join(",")).single();
    setSaving(false);
    if (error) {
      setMessage("Could not save. Check permissions or refresh for the latest settings.");
      return;
    }
    setOriginal(data);
    setForm(data);
    setMessage("Saved for future clock outs.");
  }

  return (
    <Card>
      <h3>Attendance automation</h3>
      <p className="muted">
        At or above the limit, the whole session waits for staff review.
        Early arrivals and gaps stay unassigned. No session closes automatically.
      </p>
      {form && (
        <form onSubmit={save}>
          {choices.map(([key, label]) => (
            <p key={key}>
              <label>
                <input type="checkbox" checked={form[key]} disabled={saving}
                  onChange={event => change(key, event.target.checked)} /> {label}
              </label>
            </p>
          ))}
          <Input id="review-minutes" type="number" min="1" max="1440" step="1"
            label="Minutes after scheduled end requiring review" required
            value={form.review_minutes} disabled={saving}
            onChange={event => change("review_minutes", event.target.value)} />
          <div className="form-actions">
            <Button type="submit" disabled={saving}>{saving ? "Saving..." : "Save changes"}</Button>
          </div>
        </form>
      )}
      <p role="status">{message || (!form && "Loading...")}</p>
    </Card>
  );
}
