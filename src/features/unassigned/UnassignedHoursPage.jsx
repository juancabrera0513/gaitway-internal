import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle, EyeOff, RefreshCcw, Save } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Select from "../../components/ui/Select";
import Badge from "../../components/ui/Badge";

const statusOptions = [
  { value: "pending", label: "Pending" },
  { value: "assigned", label: "Assigned" },
  { value: "ignored", label: "Ignored" },
  { value: "all", label: "All" },
];

const emptyAssignmentForm = {
  assigned_service_category_id: "",
  assigned_lesson_topic_id: "",
  assigned_staff_member_id: "",
  notes: "",
};

function UnassignedHoursPage() {
  const [rows, setRows] = useState([]);
  const [serviceCategories, setServiceCategories] = useState([]);
  const [lessonTopics, setLessonTopics] = useState([]);
  const [staffMembers, setStaffMembers] = useState([]);

  const [statusFilter, setStatusFilter] = useState("pending");
  const [dateFilter, setDateFilter] = useState("");
  const [selectedRow, setSelectedRow] = useState(null);
  const [assignmentForm, setAssignmentForm] = useState(emptyAssignmentForm);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const assignmentFormRef = useRef(null);

  useEffect(() => {
    document.title = "Unassigned Hours | GaitWay Internal";
    loadData();
  }, []);

  useEffect(() => {
    if (selectedRow && assignmentFormRef.current) {
      assignmentFormRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [selectedRow]);

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      const matchesStatus =
        statusFilter === "all" || row.status === statusFilter;

      const matchesDate = !dateFilter || row.service_date === dateFilter;

      return matchesStatus && matchesDate;
    });
  }, [rows, statusFilter, dateFilter]);

  async function loadData() {
    setLoading(true);

    const [rowsResult, categoriesResult, topicsResult, staffResult] =
      await Promise.all([
        supabase
          .from("unassigned_service_hours")
          .select(
            `
            id,
            attendance_record_id,
            participant_id,
            scheduled_shift_id,
            clock_session_id,
            service_date,
            start_at,
            end_at,
            hours,
            reason,
            status,
            assigned_service_category_id,
            assigned_lesson_topic_id,
            assigned_staff_member_id,
            notes,
            reviewed_at,
            created_at,
            participants (
              participant_code,
              first_name,
              last_name,
              programs (
                name
              )
            ),
            scheduled_shifts (
              title,
              shift_date,
              start_time,
              end_time
            ),
            service_categories:assigned_service_category_id (
              name
            ),
            lesson_topics:assigned_lesson_topic_id (
              name
            ),
            staff_members:assigned_staff_member_id (
              full_name
            )
          `
          )
          .order("service_date", { ascending: false })
          .order("start_at", { ascending: false }),

        supabase
          .from("service_categories")
          .select("id, name")
          .eq("is_active", true)
          .order("name", { ascending: true }),

        supabase
          .from("lesson_topics")
          .select("id, name")
          .eq("is_active", true)
          .order("name", { ascending: true }),

        supabase
          .from("staff_members")
          .select("id, full_name")
          .eq("is_active", true)
          .order("full_name", { ascending: true }),
      ]);

    if (rowsResult.error) {
      console.error("Error loading unassigned hours:", rowsResult.error);
      alert(rowsResult.error.message);
    } else {
      setRows(rowsResult.data || []);
    }

    if (categoriesResult.error) {
      console.error("Error loading service categories:", categoriesResult.error);
    } else {
      setServiceCategories(categoriesResult.data || []);
    }

    if (topicsResult.error) {
      console.error("Error loading lesson topics:", topicsResult.error);
    } else {
      setLessonTopics(topicsResult.data || []);
    }

    if (staffResult.error) {
      console.error("Error loading staff members:", staffResult.error);
    } else {
      setStaffMembers(staffResult.data || []);
    }

    setLoading(false);
  }

  function openAssignment(row) {
    setSelectedRow(row);

    setAssignmentForm({
      assigned_service_category_id: row.assigned_service_category_id || "",
      assigned_lesson_topic_id: row.assigned_lesson_topic_id || "",
      assigned_staff_member_id: row.assigned_staff_member_id || "",
      notes: row.notes || "",
    });
  }

  function closeAssignment() {
    setSelectedRow(null);
    setAssignmentForm(emptyAssignmentForm);
  }

  function updateAssignmentField(field, value) {
    setAssignmentForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function assignUnassignedHour(event) {
    event.preventDefault();

    if (!selectedRow) return;

    if (!assignmentForm.assigned_service_category_id) {
      alert("Please select a service category.");
      return;
    }

    setSaving(true);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const { data: updatedRow, error: updateError } = await supabase
      .from("unassigned_service_hours")
      .update({
        status: "assigned",
        assigned_service_category_id:
          assignmentForm.assigned_service_category_id,
        assigned_lesson_topic_id:
          assignmentForm.assigned_lesson_topic_id || null,
        assigned_staff_member_id:
          assignmentForm.assigned_staff_member_id || null,
        notes: assignmentForm.notes.trim() || null,
        reviewed_at: new Date().toISOString(),
        reviewed_by: user?.id || null,
      })
      .eq("id", selectedRow.id)
      .select(
        `
        id,
        attendance_record_id,
        clock_session_id,
        service_date,
        start_at,
        end_at,
        hours,
        assigned_service_category_id,
        assigned_lesson_topic_id,
        assigned_staff_member_id,
        notes
      `
      )
      .single();

    if (updateError) {
      setSaving(false);
      console.error("Error assigning unassigned hour:", updateError);
      alert(updateError.message);
      return;
    }

    const { error: deleteError } = await supabase
      .from("attendance_service_hours")
      .delete()
      .eq("unassigned_service_hour_id", selectedRow.id);

    if (deleteError) {
      setSaving(false);
      console.error("Error clearing previous assigned service hour:", deleteError);
      alert(deleteError.message);
      return;
    }

    const { error: insertError } = await supabase
      .from("attendance_service_hours")
      .insert({
        attendance_record_id: updatedRow.attendance_record_id,
        scheduled_service_block_id: null,
        service_category_id: updatedRow.assigned_service_category_id,
        lesson_topic_id: updatedRow.assigned_lesson_topic_id || null,
        staff_member_id: updatedRow.assigned_staff_member_id || null,
        service_date: updatedRow.service_date,
        start_at: updatedRow.start_at,
        end_at: updatedRow.end_at,
        hours: updatedRow.hours,
        notes: updatedRow.notes || "Assigned from Unassigned Hours review.",
        unassigned_service_hour_id: updatedRow.id,
        clock_session_id:
          updatedRow.clock_session_id || selectedRow.clock_session_id || null,
        approval_status: "approved",
        approval_source: "staff_unassigned_review",
        approved_at: new Date().toISOString(),
        approved_by: user?.id || null,
        review_notes: assignmentForm.notes.trim() || null,
      });

    if (insertError) {
      setSaving(false);
      console.error("Error creating assigned service hour:", insertError);
      alert(
        "The unassigned hour was updated, but the reportable service hour could not be created."
      );
      return;
    }

    setSaving(false);
    closeAssignment();
    await loadData();
  }

  async function ignoreUnassignedHour(row) {
    const confirmed = window.confirm(
      "Ignore this unassigned hour? It will not be included as reportable service time."
    );

    if (!confirmed) return;

    setSaving(true);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const { error: deleteError } = await supabase
      .from("attendance_service_hours")
      .delete()
      .eq("unassigned_service_hour_id", row.id);

    if (deleteError) {
      setSaving(false);
      console.error("Error clearing assigned service hour:", deleteError);
      alert(deleteError.message);
      return;
    }

    const { error } = await supabase
      .from("unassigned_service_hours")
      .update({
        status: "ignored",
        reviewed_at: new Date().toISOString(),
        reviewed_by: user?.id || null,
      })
      .eq("id", row.id);

    setSaving(false);

    if (error) {
      console.error("Error ignoring unassigned hour:", error);
      alert(error.message);
      return;
    }

    await loadData();
  }

  function formatDate(value) {
    if (!value) return "-";

    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(`${value}T00:00:00`));
  }

  function formatTime(value) {
    if (!value) return "-";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "-";

    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  function formatHours(value) {
    return Number(value || 0).toFixed(2);
  }

  function formatReason(reason) {
    const labels = {
      before_shift: "Before Shift",
      after_shift: "After Shift",
      between_blocks: "Between Blocks",
      outside_service_blocks: "Outside Service Blocks",
    };

    return labels[reason] || reason;
  }

  function getStatusVariant(status) {
    if (status === "assigned") return "success";
    if (status === "ignored") return "warning";
    return "default";
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Review</p>
          <h2>Unassigned Hours</h2>
          <p className="muted">
            Review worked time that happened outside scheduled service blocks.
          </p>
        </div>

        <Button variant="secondary" onClick={loadData} disabled={loading}>
          <RefreshCcw size={17} />
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      <Card>
        <div className="toolbar toolbar--wrap">
          <Select
            id="unassigned-status"
            label="Status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            {statusOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>

          <label className="field">
            <span className="field__label">Date</span>
            <input
              className="input"
              type="date"
              value={dateFilter}
              onChange={(event) => setDateFilter(event.target.value)}
            />
          </label>

          <Button
            variant="ghost"
            onClick={() => {
              setStatusFilter("pending");
              setDateFilter("");
            }}
          >
            Clear Filters
          </Button>
        </div>
      </Card>

      {selectedRow && (
        <div ref={assignmentFormRef}>
          <Card>
            <div className="page__header">
              <div>
                <p className="eyebrow">Assign Hours</p>
                <h3>
                  {selectedRow.participants?.participant_code} ·{" "}
                  {selectedRow.participants?.first_name}{" "}
                  {selectedRow.participants?.last_name}
                </h3>
                <p className="muted">
                  {formatDate(selectedRow.service_date)} ·{" "}
                  {formatTime(selectedRow.start_at)} -{" "}
                  {formatTime(selectedRow.end_at)} ·{" "}
                  {formatHours(selectedRow.hours)} hrs
                </p>
              </div>

              <Button variant="ghost" onClick={closeAssignment}>
                Cancel
              </Button>
            </div>

            <form onSubmit={assignUnassignedHour}>
              <div className="form-grid">
                <Select
                  id="assigned-category"
                  label="Service Category"
                  value={assignmentForm.assigned_service_category_id}
                  onChange={(event) =>
                    updateAssignmentField(
                      "assigned_service_category_id",
                      event.target.value
                    )
                  }
                  required
                >
                  <option value="">Select category</option>
                  {serviceCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </Select>

                <Select
                  id="assigned-topic"
                  label="Lesson Topic / Detail"
                  value={assignmentForm.assigned_lesson_topic_id}
                  onChange={(event) =>
                    updateAssignmentField(
                      "assigned_lesson_topic_id",
                      event.target.value
                    )
                  }
                >
                  <option value="">Optional</option>
                  {lessonTopics.map((topic) => (
                    <option key={topic.id} value={topic.id}>
                      {topic.name}
                    </option>
                  ))}
                </Select>

                <Select
                  id="assigned-staff"
                  label="Staff / Coach"
                  value={assignmentForm.assigned_staff_member_id}
                  onChange={(event) =>
                    updateAssignmentField(
                      "assigned_staff_member_id",
                      event.target.value
                    )
                  }
                >
                  <option value="">Optional</option>
                  {staffMembers.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.full_name}
                    </option>
                  ))}
                </Select>
              </div>

              <label className="field field--full">
                <span className="field__label">Notes</span>
                <textarea
                  className="input textarea"
                  value={assignmentForm.notes}
                  onChange={(event) =>
                    updateAssignmentField("notes", event.target.value)
                  }
                  placeholder="Describe what activity or service was done during this time..."
                />
              </label>

              <div className="form-actions">
                <Button type="submit" disabled={saving}>
                  <Save size={17} />
                  {saving ? "Saving..." : "Assign Hours"}
                </Button>

                <Button type="button" variant="secondary" onClick={closeAssignment}>
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <Card>
        <div className="card-header">
          <div>
            <h3>Unassigned Hours Review</h3>
            <p className="muted">
              {loading
                ? "Loading unassigned hours..."
                : `${filteredRows.length} record(s) found.`}
            </p>
          </div>
        </div>

        <div className="unassigned-hours-list">
          {!loading && filteredRows.length === 0 && (
            <div className="empty-state">
              <p>No unassigned hours found.</p>
            </div>
          )}

          {filteredRows.map((row) => (
            <div key={row.id} className="unassigned-hour-card">
              <div className="unassigned-hour-card__main">
                <div>
                  <p className="eyebrow">{formatReason(row.reason)}</p>
                  <h3>
                    {row.participants?.participant_code} ·{" "}
                    {row.participants?.first_name} {row.participants?.last_name}
                  </h3>

                  <p className="muted">
                    {row.participants?.programs?.name || "No program"} ·{" "}
                    {row.scheduled_shifts?.title || "No schedule title"}
                  </p>
                </div>

                <Badge variant={getStatusVariant(row.status)}>
                  {row.status}
                </Badge>
              </div>

              <div className="unassigned-hour-card__details">
                <div>
                  <span>Date</span>
                  <strong>{formatDate(row.service_date)}</strong>
                </div>

                <div>
                  <span>Time</span>
                  <strong>
                    {formatTime(row.start_at)} - {formatTime(row.end_at)}
                  </strong>
                </div>

                <div>
                  <span>Hours</span>
                  <strong>{formatHours(row.hours)}</strong>
                </div>

                <div>
                  <span>Assigned Category</span>
                  <strong>{row.service_categories?.name || "-"}</strong>
                </div>
              </div>

              {row.notes && (
                <p className="muted">
                  <strong>Notes:</strong> {row.notes}
                </p>
              )}

              <div className="unassigned-hour-card__actions">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => openAssignment(row)}
                  disabled={saving}
                >
                  <CheckCircle size={17} />
                  {row.status === "assigned" ? "Edit Assignment" : "Assign"}
                </Button>

                {row.status !== "ignored" && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => ignoreUnassignedHour(row)}
                    disabled={saving}
                  >
                    <EyeOff size={17} />
                    Ignore
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export default UnassignedHoursPage;