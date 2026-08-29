import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle, EyeOff, Plus, RefreshCcw, Save, Trash2 } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { buildServiceEditorRpcAllocations } from "../../lib/attendanceServiceEditor";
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

const emptyAllocation = {
  assigned_service_category_id: "",
  assigned_lesson_topic_id: "",
  assigned_staff_member_id: "",
  minutes: "",
};

function UnassignedHoursPage() {
  const [rows, setRows] = useState([]);
  const [serviceCategories, setServiceCategories] = useState([]);
  const [lessonTopics, setLessonTopics] = useState([]);
  const [staffMembers, setStaffMembers] = useState([]);

  const [statusFilter, setStatusFilter] = useState("pending");
  const [dateFilter, setDateFilter] = useState("");
  const [selectedRow, setSelectedRow] = useState(null);
  const [allocations, setAllocations] = useState([emptyAllocation]);
  const [assignmentNotes, setAssignmentNotes] = useState("");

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
            ),
            attendance_service_hours (
              id,
              service_categories (
                name
              )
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

  async function openAssignment(row) {
    setSelectedRow(row);

    const { data, error } = await supabase
      .from("attendance_service_hours")
      .select(
        "service_category_id, lesson_topic_id, staff_member_id, start_at, end_at, notes"
      )
      .eq("unassigned_service_hour_id", row.id)
      .order("start_at", { ascending: true });

    if (error) {
      console.error("Error loading service allocations:", error);
    }

    const existingAllocations = (data || []).map((allocation) => ({
      assigned_service_category_id: allocation.service_category_id || "",
      assigned_lesson_topic_id: allocation.lesson_topic_id || "",
      assigned_staff_member_id: allocation.staff_member_id || "",
      minutes: String(getMinutesBetween(allocation.start_at, allocation.end_at)),
    }));

    setAssignmentNotes(data?.[0]?.notes || row.notes || "");

    setAllocations(
      existingAllocations.length > 0
        ? existingAllocations
        : [
            {
              ...emptyAllocation,
              assigned_service_category_id:
                row.assigned_service_category_id || "",
              assigned_lesson_topic_id: row.assigned_lesson_topic_id || "",
              assigned_staff_member_id: row.assigned_staff_member_id || "",
              minutes: String(getMinutesBetween(row.start_at, row.end_at)),
            },
          ]
    );
  }

  function closeAssignment() {
    setSelectedRow(null);
    setAllocations([emptyAllocation]);
    setAssignmentNotes("");
  }

  function updateAllocation(index, field, value) {
    setAllocations((current) =>
      current.map((allocation, allocationIndex) =>
        allocationIndex === index
          ? { ...allocation, [field]: value }
          : allocation
      )
    );
  }

  function addAllocation() {
    setAllocations((current) => [...current, { ...emptyAllocation }]);
  }

  function removeAllocation(index) {
    setAllocations((current) =>
      current.filter((_, allocationIndex) => allocationIndex !== index)
    );
  }

  async function assignUnassignedHour(event) {
    event.preventDefault();

    if (!selectedRow) return;

    const totalMinutes = getMinutesBetween(selectedRow.start_at, selectedRow.end_at);
    const assignedMinutes = allocations.reduce(
      (total, allocation) => total + Number(allocation.minutes || 0),
      0
    );

    if (
      allocations.some(
        (allocation) =>
          !allocation.assigned_service_category_id ||
          !Number.isInteger(Number(allocation.minutes)) ||
          Number(allocation.minutes) <= 0
      )
    ) {
      alert("Each service needs a category and a whole number of minutes.");
      return;
    }

    if (assignedMinutes !== totalMinutes) {
      alert(`Please assign all ${totalMinutes} minutes before saving.`);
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
          allocations[0].assigned_service_category_id,
        assigned_lesson_topic_id:
          allocations[0].assigned_lesson_topic_id || null,
        assigned_staff_member_id:
          allocations[0].assigned_staff_member_id || null,
        notes: assignmentNotes.trim() || null,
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

    let proposedCursor = new Date(updatedRow.start_at);
    const normalizedAllocations = buildServiceEditorRpcAllocations(
      allocations.map((allocation) => {
        const startAt = new Date(proposedCursor);
        proposedCursor = new Date(
          proposedCursor.getTime() + Number(allocation.minutes) * 60000
        );

        return {
          service_category_id: allocation.assigned_service_category_id,
          lesson_topic_id: allocation.assigned_lesson_topic_id || null,
          staff_member_id: allocation.assigned_staff_member_id || null,
          start_at: startAt.toISOString(),
          minutes: allocation.minutes,
          notes: assignmentNotes,
        };
      }),
      {
        clockInAt: updatedRow.start_at,
        clockOutAt: updatedRow.end_at,
        fillExactRange: true,
      }
    );
    const serviceHourRows = normalizedAllocations.map((allocation) => {
      const durationHours =
        (new Date(allocation.end_at).getTime() -
          new Date(allocation.start_at).getTime()) /
        3600000;

      return {
        attendance_record_id: updatedRow.attendance_record_id,
        scheduled_service_block_id: null,
        service_category_id: allocation.service_category_id,
        lesson_topic_id: allocation.lesson_topic_id,
        staff_member_id: allocation.staff_member_id,
        service_date: updatedRow.service_date,
        start_at: allocation.start_at,
        end_at: allocation.end_at,
        hours: Number(durationHours.toFixed(4)),
        notes: allocation.notes,
        unassigned_service_hour_id: updatedRow.id,
        clock_session_id:
          updatedRow.clock_session_id || selectedRow.clock_session_id || null,
        approval_status: "approved",
        approval_source: "staff_unassigned_review",
        approved_at: new Date().toISOString(),
        approved_by: user?.id || null,
        review_notes: assignmentNotes.trim() || null,
      };
    });

    const { error: insertError } = await supabase
      .from("attendance_service_hours")
      .insert(serviceHourRows);

    if (insertError) {
      setSaving(false);
      console.error("Error creating assigned service hour:", insertError);
      alert(
        "The changes were saved, but the service hours could not be added to reports. Please try again."
      );
      return;
    }

    const { data: reviewedAttendance, error: reviewError } = await supabase
      .from("attendance_records")
      .update({
        reviewed_at: new Date().toISOString(),
        reviewed_by: user?.id || null,
      })
      .eq("id", updatedRow.attendance_record_id)
      .select("id")
      .single();

    if (reviewError || reviewedAttendance?.id !== updatedRow.attendance_record_id) {
      console.error(
        "Service hours were assigned, but attendance review could not be recorded:",
        reviewError
      );
      alert(
        "The service hours were assigned, but the Reviewed label could not be saved. Please refresh and review this record."
      );
    }

    setSaving(false);
    closeAssignment();
    await loadData();
  }

  async function ignoreUnassignedHour(row) {
    if (row.status === "assigned") {
      alert(
        "These hours are already assigned. Use \"Edit Assignment\" to change them instead of Ignore."
      );
      return;
    }

    const confirmed = window.confirm(
      "Remove these hours from reports? The attendance record will remain saved."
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

  const availableMinutes = selectedRow
    ? getMinutesBetween(selectedRow.start_at, selectedRow.end_at)
    : 0;
  const assignedMinutes = allocations.reduce(
    (total, allocation) => total + Number(allocation.minutes || 0),
    0
  );
  const remainingMinutes = availableMinutes - assignedMinutes;
  const assignmentIsComplete =
    availableMinutes > 0 &&
    remainingMinutes === 0 &&
    allocations.every(
      (allocation) =>
        allocation.assigned_service_category_id &&
        Number.isInteger(Number(allocation.minutes)) &&
        Number(allocation.minutes) > 0
    );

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
                  {formatDuration(availableMinutes)} total
                </p>
              </div>

              <Button variant="ghost" onClick={closeAssignment}>
                Cancel
              </Button>
            </div>

            <form onSubmit={assignUnassignedHour}>
              <div className="allocation-summary">
                <div>
                  <span>Available</span>
                  <strong>{formatDuration(availableMinutes)}</strong>
                </div>
                <div>
                  <span>Assigned</span>
                  <strong>{formatDuration(assignedMinutes)}</strong>
                </div>
                <div
                  className={
                    remainingMinutes === 0
                      ? "allocation-summary__remaining allocation-summary__remaining--complete"
                      : "allocation-summary__remaining"
                  }
                >
                  <span>Remaining</span>
                  <strong>
                    {remainingMinutes < 0
                      ? `${Math.abs(remainingMinutes)} min over`
                      : formatDuration(remainingMinutes)}
                  </strong>
                </div>
              </div>

              <div className="allocation-list">
                {allocations.map((allocation, index) => (
                  <div className="allocation-card" key={index}>
                    <div className="allocation-card__header">
                      <h4>Service {index + 1}</h4>
                      {allocations.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => removeAllocation(index)}
                          aria-label={`Remove service ${index + 1}`}
                        >
                          <Trash2 size={16} /> Remove
                        </Button>
                      )}
                    </div>

                    <div className="allocation-card__fields">
                      <Select
                        id={`assigned-category-${index}`}
                        label="Service Category"
                        value={allocation.assigned_service_category_id}
                        onChange={(event) =>
                          updateAllocation(
                            index,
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

                      <label className="field allocation-minutes">
                        <span className="field__label">Duration</span>
                        <div className="allocation-minutes__input">
                          <input
                            className="input"
                            type="number"
                            min="1"
                            step="1"
                            inputMode="numeric"
                            value={allocation.minutes}
                            onChange={(event) =>
                              updateAllocation(index, "minutes", event.target.value)
                            }
                            required
                          />
                          <span>minutes</span>
                        </div>
                      </label>

                      <Select
                        id={`assigned-topic-${index}`}
                        label="Lesson Topic / Detail"
                        value={allocation.assigned_lesson_topic_id}
                        onChange={(event) =>
                          updateAllocation(
                            index,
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
                        id={`assigned-staff-${index}`}
                        label="Staff / Coach"
                        value={allocation.assigned_staff_member_id}
                        onChange={(event) =>
                          updateAllocation(
                            index,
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

                  </div>
                ))}
              </div>

              <div className="allocation-footer">
                <Button type="button" variant="secondary" onClick={addAllocation}>
                  <Plus size={17} /> Add another service
                </Button>

                <label className="field allocation-notes">
                  <span className="field__label">Notes</span>
                  <input
                    className="input"
                    value={assignmentNotes}
                    onChange={(event) => setAssignmentNotes(event.target.value)}
                    placeholder="Optional note for this assignment..."
                  />
                </label>
              </div>

              <div className="form-actions">
                <Button type="submit" disabled={saving || !assignmentIsComplete}>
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
                  <span>Duration</span>
                  <strong>
                    {formatDuration(getMinutesBetween(row.start_at, row.end_at))}
                  </strong>
                </div>

                <div>
                  <span>Assigned Services</span>
                  <strong>
                    {row.attendance_service_hours?.length > 1
                      ? `${row.attendance_service_hours.length} services`
                      : row.attendance_service_hours?.[0]?.service_categories
                          ?.name || row.service_categories?.name || "-"}
                  </strong>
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

                {row.status === "pending" && (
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

function getMinutesBetween(startAt, endAt) {
  const start = new Date(startAt);
  const end = new Date(endAt);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
}

function formatDuration(minutes) {
  const safeMinutes = Math.max(0, Number(minutes) || 0);
  const hours = Math.floor(safeMinutes / 60);
  const remaining = safeMinutes % 60;

  if (hours === 0) return `${remaining} min`;
  if (remaining === 0) return `${hours} hr`;
  return `${hours} hr ${remaining} min`;
}

export default UnassignedHoursPage;
