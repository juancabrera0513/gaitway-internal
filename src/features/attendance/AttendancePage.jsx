import { useEffect, useMemo, useState } from "react";
import { Edit, RefreshCcw, Search } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { autoMarkAbsencesForEndedShifts } from "../../lib/attendanceAutomation";
import { recalculateAttendanceServiceHours } from "../../lib/serviceHours";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";
import Badge from "../../components/ui/Badge";

const statusOptions = [
  "scheduled",
  "present",
  "late",
  "absent",
  "make_up",
  "excused",
  "cancelled",
];

const emptyEditForm = {
  clock_in_at: "",
  clock_out_at: "",
  happy_score_in: "",
  happy_score_out: "",
  status: "",
  adjustment_reason: "",
};

function AttendancePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialScheduleFilter = searchParams.get("scheduleId") || "";

  const [records, setRecords] = useState([]);
  const [participants, setParticipants] = useState([]);
  const [schedules, setSchedules] = useState([]);

  const [search, setSearch] = useState("");
  const [participantFilter, setParticipantFilter] = useState("");
  const [scheduleFilter, setScheduleFilter] = useState(initialScheduleFilter);
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [loading, setLoading] = useState(true);

  const [editingRecord, setEditingRecord] = useState(null);
  const [editForm, setEditForm] = useState(emptyEditForm);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    document.title = "Attendance | GaitWay Internal";
    initAttendancePage();
  }, []);

  useEffect(() => {
    const scheduleId = searchParams.get("scheduleId") || "";
    setScheduleFilter(scheduleId);
  }, [searchParams]);

  async function initAttendancePage() {
    setLoading(true);
    await autoMarkAbsencesForEndedShifts();
    await loadData();
    setLoading(false);
  }

  async function loadData() {
    const [recordsResult, participantsResult, schedulesResult] =
      await Promise.all([
        supabase
          .from("attendance_records")
          .select(
            `
            id,
            participant_id,
            scheduled_shift_id,
            attendance_date,
            clock_in_at,
            clock_out_at,
            happy_score_in,
            happy_score_out,
            status,
            clock_status,
            manually_adjusted,
            adjustment_reason,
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
            attendance_service_hours (
              id,
              service_date,
              start_at,
              end_at,
              hours,
              service_categories (
                name
              ),
              lesson_topics (
                name
              )
            )
          `
          )
          .order("created_at", { ascending: false }),

        supabase
          .from("participants")
          .select("id, participant_code, first_name, last_name")
          .eq("status", "active")
          .order("participant_code", { ascending: true }),

        supabase
          .from("scheduled_shifts")
          .select("id, title, shift_date, start_time, end_time")
          .order("shift_date", { ascending: false })
          .order("start_time", { ascending: true }),
      ]);

    if (recordsResult.error) {
      console.error("Error loading attendance:", recordsResult.error);
      alert(recordsResult.error.message);
    } else {
      setRecords(recordsResult.data || []);
    }

    if (participantsResult.error) {
      console.error("Error loading participants:", participantsResult.error);
      alert(participantsResult.error.message);
    } else {
      setParticipants(participantsResult.data || []);
    }

    if (schedulesResult.error) {
      console.error("Error loading schedules:", schedulesResult.error);
    } else {
      setSchedules(schedulesResult.data || []);
    }
  }

  async function refreshAttendance() {
    setLoading(true);
    await autoMarkAbsencesForEndedShifts();
    await loadData();
    setLoading(false);
  }

  const filteredRecords = useMemo(() => {
    const searchValue = search.trim().toLowerCase();

    return records.filter((record) => {
      const participant = record.participants;

      const fullName = `${participant?.first_name || ""} ${
        participant?.last_name || ""
      }`.toLowerCase();

      const matchesSearch =
        !searchValue ||
        participant?.participant_code?.toLowerCase().includes(searchValue) ||
        fullName.includes(searchValue) ||
        participant?.programs?.name?.toLowerCase().includes(searchValue) ||
        record.scheduled_shifts?.title?.toLowerCase().includes(searchValue);

      const matchesParticipant =
        !participantFilter || record.participant_id === participantFilter;

      const matchesSchedule =
        !scheduleFilter || record.scheduled_shift_id === scheduleFilter;

      const matchesStatus = !statusFilter || record.status === statusFilter;

      const matchesDate = !dateFilter || record.attendance_date === dateFilter;

      return (
        matchesSearch &&
        matchesParticipant &&
        matchesSchedule &&
        matchesStatus &&
        matchesDate
      );
    });
  }, [
    records,
    search,
    participantFilter,
    scheduleFilter,
    statusFilter,
    dateFilter,
  ]);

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

    if (typeof value === "string" && value.includes(":") && !value.includes("T")) {
      const [hour, minute] = value.split(":");
      const date = new Date();
      date.setHours(Number(hour), Number(minute), 0, 0);

      return new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
      }).format(date);
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "-";
    }

    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  function formatScheduleOption(schedule) {
    const title = schedule.title || "Untitled Schedule";
    const shortTitle = title.length > 32 ? `${title.slice(0, 32)}...` : title;

    return `${schedule.shift_date || "-"} · ${shortTitle}`;
  }

  function getServiceHoursTotal(record) {
    const rows = record.attendance_service_hours || [];

    return rows.reduce((total, row) => {
      return total + Number(row.hours || 0);
    }, 0);
  }

  function formatServiceHoursTotal(record) {
    const total = getServiceHoursTotal(record);

    if (total <= 0) return "-";

    return `${total.toFixed(2)} hrs`;
  }

  function formatServiceHourLabel(row) {
    const category = row.service_categories?.name || "Service";
    const topic = row.lesson_topics?.name;

    if (topic) {
      return `${category} · ${topic}`;
    }

    return category;
  }

  function formatStatusLabel(status) {
    const labels = {
      scheduled: "Scheduled",
      present: "Present",
      late: "Late",
      absent: "Absent",
      make_up: "Make-Up",
      excused: "Excused",
      cancelled: "Cancelled",
      clocked_in: "Clocked In",
      clocked_out: "Clocked Out",
      not_started: "Not Started",
    };

    return labels[status] || status;
  }

  function getStatusVariant(status) {
    if (status === "present") return "success";
    if (status === "late") return "warning";
    if (status === "make_up") return "warning";
    if (status === "absent") return "danger";
    if (status === "excused") return "warning";
    if (status === "cancelled") return "danger";

    return "default";
  }

  function toDatetimeLocal(value) {
    if (!value) return "";

    const date = new Date(value);
    const offset = date.getTimezoneOffset();
    const localDate = new Date(date.getTime() - offset * 60 * 1000);

    return localDate.toISOString().slice(0, 16);
  }

  function fromDatetimeLocal(value) {
    if (!value) return null;

    return new Date(value).toISOString();
  }

  function openEditForm(record) {
    setEditingRecord(record);

    setEditForm({
      clock_in_at: toDatetimeLocal(record.clock_in_at),
      clock_out_at: toDatetimeLocal(record.clock_out_at),
      happy_score_in: record.happy_score_in ?? "",
      happy_score_out: record.happy_score_out ?? "",
      status: record.status || "scheduled",
      adjustment_reason: record.adjustment_reason || "",
    });
  }

  function closeEditForm() {
    setEditingRecord(null);
    setEditForm(emptyEditForm);
  }

  function updateEditField(field, value) {
    setEditForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function handleSaveEdit(event) {
    event.preventDefault();

    if (!editingRecord) return;

    if (!editForm.adjustment_reason.trim()) {
      alert("Please enter a reason for this manual adjustment.");
      return;
    }

    setSaving(true);

    const clockInAt = fromDatetimeLocal(editForm.clock_in_at);
    const clockOutAt = fromDatetimeLocal(editForm.clock_out_at);

    let clockStatus = "not_started";

    if (clockInAt && !clockOutAt) {
      clockStatus = "clocked_in";
    }

    if (clockInAt && clockOutAt) {
      clockStatus = "clocked_out";
    }

    const { error } = await supabase
      .from("attendance_records")
      .update({
        clock_in_at: clockInAt,
        clock_out_at: clockOutAt,
        happy_score_in: editForm.happy_score_in
          ? Number(editForm.happy_score_in)
          : null,
        happy_score_out: editForm.happy_score_out
          ? Number(editForm.happy_score_out)
          : null,
        status: editForm.status,
        clock_status: clockStatus,
        manually_adjusted: true,
        adjustment_reason: editForm.adjustment_reason.trim(),
      })
      .eq("id", editingRecord.id);

    if (error) {
      setSaving(false);
      console.error("Error updating attendance:", error);
      alert(error.message);
      return;
    }

    if (editingRecord.scheduled_shift_id) {
      await supabase
        .from("scheduled_shift_participants")
        .update({ status: editForm.status })
        .eq("scheduled_shift_id", editingRecord.scheduled_shift_id)
        .eq("participant_id", editingRecord.participant_id);
    }

    const recalculationResult = await recalculateAttendanceServiceHours(
      editingRecord.id
    );

    if (!recalculationResult.success) {
      console.error(
        "Service hours recalculation failed:",
        recalculationResult.error
      );

      alert(
        "Attendance was updated, but service hours could not be refreshed. Please review this record."
      );
    }

    setSaving(false);
    closeEditForm();
    await refreshAttendance();
  }

  function handleScheduleFilterChange(value) {
    setScheduleFilter(value);

    if (value) {
      setSearchParams({ scheduleId: value });
    } else {
      setSearchParams({});
    }
  }

  function clearFilters() {
    setSearch("");
    setParticipantFilter("");
    setScheduleFilter("");
    setStatusFilter("");
    setDateFilter("");
    setSearchParams({});
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Tracking</p>
          <h2>Attendance</h2>
        </div>

        <Button variant="secondary" onClick={refreshAttendance} disabled={loading}>
          <RefreshCcw size={17} />
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      <Card>
        <div className="toolbar toolbar--wrap attendance-filters">
          <div className="search-box">
            <Search size={18} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by Client ID, name, program, or schedule..."
            />
          </div>

          <Input
            id="date-filter"
            label="Date"
            type="date"
            value={dateFilter}
            onChange={(event) => setDateFilter(event.target.value)}
          />

          <Select
            id="schedule-filter"
            label="Schedule"
            value={scheduleFilter}
            onChange={(event) => handleScheduleFilterChange(event.target.value)}
          >
            <option value="">All schedules</option>
            {schedules.map((schedule) => (
              <option key={schedule.id} value={schedule.id}>
                {formatScheduleOption(schedule)}
              </option>
            ))}
          </Select>

          <Select
            id="participant-filter"
            label="Participant"
            value={participantFilter}
            onChange={(event) => setParticipantFilter(event.target.value)}
          >
            <option value="">All participants</option>
            {participants.map((participant) => (
              <option key={participant.id} value={participant.id}>
                {participant.participant_code} - {participant.first_name}{" "}
                {participant.last_name}
              </option>
            ))}
          </Select>

          <Select
            id="status-filter"
            label="Status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="">All statuses</option>
            {statusOptions.map((status) => (
              <option key={status} value={status}>
                {formatStatusLabel(status)}
              </option>
            ))}
          </Select>

          <Button
            className="attendance-clear-btn"
            variant="ghost"
            onClick={clearFilters}
          >
            Clear Filters
          </Button>
        </div>
      </Card>

      {editingRecord && (
        <Card>
          <div className="page__header">
            <div>
              <p className="eyebrow">Manual Correction</p>
              <h3>
                Edit Attendance: {editingRecord.participants?.participant_code} ·{" "}
                {editingRecord.participants?.first_name}{" "}
                {editingRecord.participants?.last_name}
              </h3>
            </div>

            <Button variant="ghost" onClick={closeEditForm}>
              Cancel
            </Button>
          </div>

          <form onSubmit={handleSaveEdit}>
            <div className="form-grid">
              <Input
                id="edit-clock-in"
                label="Clock In"
                type="datetime-local"
                value={editForm.clock_in_at}
                onChange={(event) =>
                  updateEditField("clock_in_at", event.target.value)
                }
              />

              <Input
                id="edit-clock-out"
                label="Clock Out"
                type="datetime-local"
                value={editForm.clock_out_at}
                onChange={(event) =>
                  updateEditField("clock_out_at", event.target.value)
                }
              />

              <Select
                id="edit-happy-in"
                label="Happy Score In"
                value={editForm.happy_score_in}
                onChange={(event) =>
                  updateEditField("happy_score_in", event.target.value)
                }
              >
                <option value="">None</option>
                {Array.from({ length: 10 }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    {index + 1}
                  </option>
                ))}
              </Select>

              <Select
                id="edit-happy-out"
                label="Happy Score Out"
                value={editForm.happy_score_out}
                onChange={(event) =>
                  updateEditField("happy_score_out", event.target.value)
                }
              >
                <option value="">None</option>
                {Array.from({ length: 10 }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    {index + 1}
                  </option>
                ))}
              </Select>

              <Select
                id="edit-status"
                label="Status"
                value={editForm.status}
                onChange={(event) =>
                  updateEditField("status", event.target.value)
                }
              >
                {statusOptions.map((status) => (
                  <option key={status} value={status}>
                    {formatStatusLabel(status)}
                  </option>
                ))}
              </Select>
            </div>

            <label className="field field--full">
              <span className="field__label">Adjustment Reason</span>
              <textarea
                className="input textarea"
                value={editForm.adjustment_reason}
                onChange={(event) =>
                  updateEditField("adjustment_reason", event.target.value)
                }
                placeholder="Example: participant forgot to clock out, corrected by staff."
                required
              />
            </label>

            <div className="form-actions">
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save Correction"}
              </Button>

              <Button type="button" variant="secondary" onClick={closeEditForm}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <div className="card-header">
          <div>
            <h3>Attendance Records</h3>
            <p className="muted">
              {loading
                ? "Loading attendance..."
                : `${filteredRecords.length} attendance record(s) found.`}
            </p>
          </div>
        </div>

        <div className="table-wrap attendance-desktop-table">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Client ID</th>
                <th>Participant</th>
                <th>Program</th>
                <th>Schedule</th>
                <th>Clock In</th>
                <th>Clock Out</th>
                <th>Happy Scores</th>
                <th>Service Hours</th>
                <th>Status</th>
                <th>Manual</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {!loading && filteredRecords.length === 0 && (
                <tr>
                  <td colSpan="12" className="empty-cell">
                    No attendance records found.
                  </td>
                </tr>
              )}

              {filteredRecords.map((record) => (
                <tr key={record.id}>
                  <td>{formatDate(record.attendance_date)}</td>

                  <td>
                    <strong>{record.participants?.participant_code}</strong>
                  </td>

                  <td>
                    {record.participants?.first_name}{" "}
                    {record.participants?.last_name}
                  </td>

                  <td>{record.participants?.programs?.name || "-"}</td>

                  <td>
                    {record.scheduled_shifts?.title ||
                      "Unscheduled / Make-Up Shift"}
                  </td>

                  <td>{formatTime(record.clock_in_at)}</td>

                  <td>{formatTime(record.clock_out_at)}</td>

                  <td>
                    In: {record.happy_score_in ?? "-"} / Out:{" "}
                    {record.happy_score_out ?? "-"}
                  </td>

                  <td>
                    {record.attendance_service_hours?.length > 0 ? (
                      <div className="service-hours-cell">
                        <strong>{formatServiceHoursTotal(record)}</strong>

                        {record.attendance_service_hours.map((row) => (
                          <span key={row.id}>
                            {formatServiceHourLabel(row)}:{" "}
                            {Number(row.hours || 0).toFixed(2)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="muted">-</span>
                    )}
                  </td>

                  <td>
                    <Badge variant={getStatusVariant(record.status)}>
                      {formatStatusLabel(record.status)}
                    </Badge>
                  </td>

                  <td>
                    {record.manually_adjusted ? (
                      <Badge variant="warning">Adjusted</Badge>
                    ) : (
                      "-"
                    )}
                  </td>

                  <td>
                    <Button
                      variant="secondary"
                      onClick={() => openEditForm(record)}
                    >
                      <Edit size={16} />
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="attendance-mobile-list">
          {!loading && filteredRecords.length === 0 && (
            <div className="empty-state">
              <p>No attendance records found.</p>
            </div>
          )}

          {filteredRecords.map((record) => (
            <details className="attendance-mobile-card" key={record.id}>
              <summary>
                <div className="attendance-mobile-card__top">
                  <div className="attendance-mobile-card__name">
                    <span>{formatDate(record.attendance_date)}</span>
                    <strong>
                      {record.participants?.participant_code} ·{" "}
                      {record.participants?.first_name}{" "}
                      {record.participants?.last_name}
                    </strong>
                  </div>

                  <Badge variant={getStatusVariant(record.status)}>
                    {formatStatusLabel(record.status)}
                  </Badge>
                </div>

                <div className="attendance-mobile-card__meta">
                  <span>{record.participants?.programs?.name || "-"}</span>

                  <span>
                    {record.scheduled_shifts?.title
                      ? `Schedule: ${record.scheduled_shifts.title}`
                      : "Unscheduled / Make-Up Shift"}
                  </span>

                  <span>
                    {formatTime(record.clock_in_at)} -{" "}
                    {formatTime(record.clock_out_at)}
                  </span>

                  <span>Tap to view details</span>
                </div>
              </summary>

              <div className="attendance-mobile-card__body">
                <div className="attendance-mobile-detail">
                  <span>Clock In</span>
                  <strong>{formatTime(record.clock_in_at)}</strong>
                </div>

                <div className="attendance-mobile-detail">
                  <span>Clock Out</span>
                  <strong>{formatTime(record.clock_out_at)}</strong>
                </div>

                <div className="attendance-mobile-detail">
                  <span>Happy Scores</span>
                  <strong>
                    In: {record.happy_score_in ?? "-"} / Out:{" "}
                    {record.happy_score_out ?? "-"}
                  </strong>
                </div>

                <div className="attendance-mobile-detail">
                  <span>Service Hours</span>
                  {record.attendance_service_hours?.length > 0 ? (
                    <div className="service-hours-cell">
                      <strong>{formatServiceHoursTotal(record)}</strong>

                      {record.attendance_service_hours.map((row) => (
                        <span key={row.id}>
                          {formatServiceHourLabel(row)}:{" "}
                          {Number(row.hours || 0).toFixed(2)}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <strong>-</strong>
                  )}
                </div>

                <div className="attendance-mobile-detail">
                  <span>Manual Adjustment</span>
                  <strong>
                    {record.manually_adjusted ? "Adjusted" : "No"}
                  </strong>
                </div>

                <div className="attendance-mobile-actions">
                  <Button
                    variant="secondary"
                    onClick={() => openEditForm(record)}
                  >
                    <Edit size={16} />
                    Edit Attendance
                  </Button>
                </div>
              </div>
            </details>
          ))}
        </div>
      </Card>
    </div>
  );
}

export default AttendancePage;