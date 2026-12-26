import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle,
  Clock,
  EyeOff,
  RefreshCcw,
  Save,
} from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import {
  closeClockSession,
  loadClockSessionReviewOptions,
  resolveReviewedClockSession,
} from "../../lib/clockSessions";
import {
  resolveEditedDateTime,
  toDatetimeLocal,
} from "../../lib/minutePrecisionDateTime";
import { useSessionAlerts, warningLabels } from "../../lib/useSessionAlerts";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";
import Badge from "../../components/ui/Badge";

const emptyCloseForm = {
  actual_clock_out_at: "",
  happy_score_out: "",
  notes: "",
};

const emptyReviewForm = {
  mode: "selected_schedules",
  selected_schedule_ids: [],
  clock_in_at: "",
  clock_out_at: "",
  happy_score_out: "",
  notes: "",
};

function OpenClockSessionsPage() {
  const [sessions, setSessions] = useState([]);
  const { alerts, failed } = useSessionAlerts(sessions);
  const reviewCount = sessions.filter(s => s.status === "needs_review").length;
  const [statusFilter, setStatusFilter] = useState("open");

  const [selectedSession, setSelectedSession] = useState(null);
  const [closeForm, setCloseForm] = useState(emptyCloseForm);

  const [reviewSession, setReviewSession] = useState(null);
  const [reviewSchedules, setReviewSchedules] = useState([]);
  const [reviewForm, setReviewForm] = useState(emptyReviewForm);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);

  const closeFormRef = useRef(null);
  const reviewFormRef = useRef(null);

  useEffect(() => {
    document.title = "Open Clock Sessions | GaitWay Internal";
    loadSessions();
  }, []);

  useEffect(() => {
    if (selectedSession && closeFormRef.current) {
      closeFormRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [selectedSession]);

  useEffect(() => {
    if (reviewSession && reviewFormRef.current) {
      reviewFormRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [reviewSession]);

  const filteredSessions = useMemo(() => {
    return sessions.filter((session) => {
      if (statusFilter === "all") return true;
      return session.status === statusFilter;
    });
  }, [sessions, statusFilter]);

  async function loadSessions() {
    setLoading(true);

    const { data, error } = await supabase
      .from("participant_clock_sessions")
      .select(
        `
        id,
        participant_id,
        session_date,
        clock_in_at,
        clock_out_at,
        happy_score_in,
        happy_score_out,
        status,
        close_reason,
        automation_review,
        notes,
        created_at,
        participants (
          participant_code,
          first_name,
          last_name,
          programs (
            name
          )
        )
      `
      )
      .in("status", ["open", "needs_review"])
      .order("clock_in_at", { ascending: false });

    if (error) {
      console.error("Error loading clock sessions:", error);
      alert(error.message);
    } else {
      setSessions(data || []);
    }

    setLoading(false);
  }

  function openCloseForm(session) {
    closeReviewForm();
    setSelectedSession(session);

    setCloseForm({
      actual_clock_out_at: toDatetimeLocal(new Date()),
      happy_score_out: "",
      notes: "",
    });
  }

  function closeCloseForm() {
    setSelectedSession(null);
    setCloseForm(emptyCloseForm);
  }

  async function openReviewForm(session) {
    closeCloseForm();

    setReviewLoading(true);
    setReviewSession(session);
    setReviewSchedules([]);
    setReviewForm({
      mode: "selected_schedules",
      selected_schedule_ids: [],
      clock_in_at: toDatetimeLocal(session.clock_in_at),
      clock_out_at: toDatetimeLocal(session.clock_out_at),
      happy_score_out: session.happy_score_out ?? "",
      notes: session.notes || "",
    });

    const result = await loadClockSessionReviewOptions(session.id);

    setReviewLoading(false);

    if (!result.success) {
      console.error("Error loading review options:", result.error);
      alert(result.error?.message || "Unable to load review options.");
      return;
    }

    setReviewSession(result.session || session);
    setReviewSchedules(result.schedules || []);

    if ((result.schedules || []).length === 1) {
      setReviewForm((current) => ({
        ...current,
        selected_schedule_ids: [result.schedules[0].scheduled_shift_id],
      }));
    }
  }

  function closeReviewForm() {
    setReviewSession(null);
    setReviewSchedules([]);
    setReviewForm(emptyReviewForm);
  }

  async function refreshReviewScheduleMatches() {
    if (!reviewSession) return;

    if (!reviewForm.clock_in_at || !reviewForm.clock_out_at) {
      alert("Please enter both clock in and clock out times.");
      return;
    }

    const clockInAt = resolveEditedDateTime(
      reviewForm.clock_in_at,
      reviewSession.clock_in_at
    );
    const clockOutAt = resolveEditedDateTime(
      reviewForm.clock_out_at,
      reviewSession.clock_out_at
    );

    if (new Date(clockOutAt) <= new Date(clockInAt)) {
      alert("Clock out time must be after clock in time.");
      return;
    }

    setReviewLoading(true);

    const result = await loadClockSessionReviewOptions(reviewSession.id, {
      clockInAtOverride: clockInAt,
      clockOutAtOverride: clockOutAt,
    });

    setReviewLoading(false);

    if (!result.success) {
      console.error("Error refreshing review options:", result.error);
      alert(result.error?.message || "Unable to refresh schedule matches.");
      return;
    }

    setReviewSession(result.session || reviewSession);
    setReviewSchedules(result.schedules || []);
    setReviewForm((current) => {
      const availableIds = new Set(
        (result.schedules || []).map((schedule) => schedule.scheduled_shift_id)
      );
      const selected = current.selected_schedule_ids.filter((id) =>
        availableIds.has(id)
      );

      if (selected.length === 0 && (result.schedules || []).length === 1) {
        selected.push(result.schedules[0].scheduled_shift_id);
      }

      return {
        ...current,
        selected_schedule_ids: selected,
      };
    });
  }

  function updateCloseField(field, value) {
    setCloseForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function updateReviewField(field, value) {
    setReviewForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function toggleReviewSchedule(scheduleId) {
    setReviewForm((current) => {
      const selectedSet = new Set(current.selected_schedule_ids);

      if (selectedSet.has(scheduleId)) {
        selectedSet.delete(scheduleId);
      } else {
        selectedSet.add(scheduleId);
      }

      return {
        ...current,
        selected_schedule_ids: Array.from(selectedSet),
      };
    });
  }

  async function handleCloseSession(event) {
    event.preventDefault();

    if (!selectedSession) return;

    if (!closeForm.actual_clock_out_at) {
      alert("Please enter the actual clock out time.");
      return;
    }

    if (!closeForm.happy_score_out) {
      alert("Please select a Happy Score Out.");
      return;
    }

    if (!closeForm.notes.trim()) {
      alert("Please enter a note for this correction.");
      return;
    }

    setSaving(true);

    const result = await closeClockSession({
      sessionId: selectedSession.id,
      happyScoreOut: Number(closeForm.happy_score_out),
      closeReason: "manual_staff_close",
      notes: closeForm.notes.trim(),
      clockOutAtOverride: resolveEditedDateTime(
        closeForm.actual_clock_out_at,
        null
      ),
    });

    setSaving(false);

    if (!result.success && !result.needsReview) {
      console.error("Manual close failed:", result.error);
      alert(result.error?.message || "The session could not be closed.");
      return;
    }

    closeCloseForm();
    await loadSessions();

    if (result.needsReview) {
      alert("Session was closed, but it needs review.");
    } else {
      alert("The participant was clocked out and their hours were saved.");
    }
  }

  async function handleResolveSession(event) {
    event.preventDefault();

    if (!reviewSession) return;

    if (
      reviewForm.mode === "selected_schedules" &&
      reviewForm.selected_schedule_ids.length === 0
    ) {
      alert("Please select at least one schedule to process.");
      return;
    }

    if (!reviewForm.clock_in_at || !reviewForm.clock_out_at) {
      alert("Please enter both clock in and clock out times.");
      return;
    }

    const reviewedClockInAt = resolveEditedDateTime(
      reviewForm.clock_in_at,
      reviewSession.clock_in_at
    );
    const reviewedClockOutAt = resolveEditedDateTime(
      reviewForm.clock_out_at,
      reviewSession.clock_out_at
    );

    if (new Date(reviewedClockOutAt) <= new Date(reviewedClockInAt)) {
      alert("Clock out time must be after clock in time.");
      return;
    }

    if (
      (reviewForm.mode === "void" || reviewForm.mode === "unassigned") &&
      !reviewForm.notes.trim()
    ) {
      alert("Please add a review note before continuing.");
      return;
    }

    if (reviewForm.mode === "void") {
      const confirmed = window.confirm(
        "Void this session? This session will not count toward attendance, service hours, or grant reporting."
      );

      if (!confirmed) return;
    }

    setSaving(true);

    const result = await resolveReviewedClockSession({
      sessionId: reviewSession.id,
      mode: reviewForm.mode,
      selectedScheduleIds: reviewForm.selected_schedule_ids,
      notes: reviewForm.notes,
      clockInAtOverride: reviewedClockInAt,
      clockOutAtOverride: reviewedClockOutAt,
      happyScoreOutOverride: reviewForm.happy_score_out,
    });

    setSaving(false);

    if (!result.success) {
      console.error("Review resolve failed:", result.error);
      alert(result.error?.message || "The session could not be resolved.");
      return;
    }

    closeReviewForm();
    await loadSessions();

    if (reviewForm.mode === "void") {
      alert("Session voided successfully.");
    } else if (reviewForm.mode === "unassigned") {
      alert("Session sent to Unassigned Hours successfully.");
    } else {
      alert("The attendance was reviewed and saved.");
    }
  }

  function formatDate(value) {
    if (!value) return "-";

    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(`${value}T00:00:00`));
  }

  function formatDateTime(value) {
    if (!value) return "-";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "-";

    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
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

    if (Number.isNaN(date.getTime())) return "-";

    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  function calculateOpenHours(session) {
    if (!session.clock_in_at) return "-";

    const start = new Date(session.clock_in_at);
    const end = session.clock_out_at ? new Date(session.clock_out_at) : new Date();

    const diffMs = end.getTime() - start.getTime();

    if (diffMs <= 0) return "0.00";

    return (diffMs / 1000 / 60 / 60).toFixed(2);
  }

  function getStatusVariant(status) {
    if (status === "open") return "success";
    if (status === "needs_review") return "warning";
    return "default";
  }

  function formatStatus(status) {
    const labels = {
      open: "Open",
      closed: "Closed",
      needs_review: "Needs Review",
    };

    return labels[status] || status;
  }

  function formatCloseReason(reason) {
    const labels = {
      schedule_conflict: "Overlapping Schedules",
      processing_failed: "Processing Failed",
      review_processing_failed: "Review Processing Failed",
      manual_staff_close: "Manual Staff Close",
      kiosk: "Kiosk",
      staff_clock_page: "Staff Clock Page",
      reviewed_selected_schedules: "Reviewed, Selected Schedule",
      reviewed_as_unassigned: "Reviewed as Unassigned",
      voided: "Voided",
    };

    return labels[reason] || reason || "-";
  }

  function formatScheduleRange(schedule) {
    if (!schedule?.scheduled_shifts) return "-";

    const shift = schedule.scheduled_shifts;

    return `${formatDate(shift.shift_date)} · ${formatTime(
      shift.start_time
    )} - ${formatTime(shift.end_time)}`;
  }

  function getParticipantName(session) {
    return `${session.participants?.participant_code || ""} · ${
      session.participants?.first_name || ""
    } ${session.participants?.last_name || ""}`.trim();
  }

  function getReviewConsequenceText() {
    if (reviewForm.mode === "selected_schedules") {
      return "This will mark attendance and calculate service hours for the selected schedule.";
    }

    if (reviewForm.mode === "unassigned") {
      return "This keeps the time worked, but sends the hours to Unassigned Hours so staff can choose the service later.";
    }

    if (reviewForm.mode === "void") {
      return "This removes the session from attendance, service hours, and reports.";
    }

    return "";
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Staff Review</p>
          <h2>Open Clock Sessions</h2>
          <p className="muted">
            Review participants who are still checked in or sessions that need attention.
          </p>
        </div>

        <Button variant="secondary" onClick={loadSessions} disabled={loading}>
          <RefreshCcw size={17} />
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      <Card>
        <div className="toolbar toolbar--wrap">
          <Select
            id="session-status"
            label="Status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="open">Open</option>
            <option value="needs_review">Needs Review ({reviewCount})</option>
            <option value="all">All</option>
          </Select>
        </div>
      </Card>

      {failed && <p role="alert">Overdue alerts unavailable. Refresh to retry.</p>}
      {reviewCount > 0 && statusFilter === "open" && (
        <Button variant="secondary" onClick={() => setStatusFilter("needs_review")}>
          View sessions needing review ({reviewCount})
        </Button>
      )}

      {selectedSession && (
        <div ref={closeFormRef}>
          <Card>
            <div className="page__header">
              <div>
                <p className="eyebrow">Manual Close</p>
                <h3>{getParticipantName(selectedSession)}</h3>
                <p className="muted">
                  Checked in at {formatDateTime(selectedSession.clock_in_at)}
                </p>
              </div>

              <Button variant="ghost" onClick={closeCloseForm}>
                Cancel
              </Button>
            </div>

            <form onSubmit={handleCloseSession}>
              <div className="form-grid">
                <Input
                  id="actual-clock-out"
                  label="Actual Clock Out Time"
                  type="datetime-local"
                  value={closeForm.actual_clock_out_at}
                  onChange={(event) =>
                    updateCloseField("actual_clock_out_at", event.target.value)
                  }
                  required
                />

                <Select
                  id="manual-happy-score-out"
                  label="Happy Score Out"
                  value={closeForm.happy_score_out}
                  onChange={(event) =>
                    updateCloseField("happy_score_out", event.target.value)
                  }
                  required
                >
                  <option value="">Select score</option>
                  {Array.from({ length: 10 }, (_, index) => (
                    <option key={index + 1} value={index + 1}>
                      {index + 1}
                    </option>
                  ))}
                </Select>
              </div>

              <label className="field field--full">
                <span className="field__label">Note</span>
                <textarea
                  className="input textarea"
                  value={closeForm.notes}
                  onChange={(event) =>
                    updateCloseField("notes", event.target.value)
                  }
                  placeholder="Example: Corrected missed clock out."
                  required
                />
              </label>

              <div className="form-actions">
                <Button type="submit" disabled={saving}>
                  <Save size={17} />
                  {saving ? "Processing..." : "Close and Process Hours"}
                </Button>

                <Button type="button" variant="secondary" onClick={closeCloseForm}>
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {reviewSession && (
        <div ref={reviewFormRef}>
          <Card>
            <div className="page__header">
              <div>
                <p className="eyebrow">Review Clock Time</p>
                <h3>{getParticipantName(reviewSession)}</h3>
                <p className="muted">
                  {formatDateTime(reviewSession.clock_in_at)} -{" "}
                  {formatDateTime(reviewSession.clock_out_at)} ·{" "}
                  {calculateOpenHours(reviewSession)} hrs
                </p>
              </div>

              <Button variant="ghost" onClick={closeReviewForm}>
                Cancel
              </Button>
            </div>

            <div className="review-context-box">
              <div>
                <span>Why it needs review</span>
                <strong>{formatCloseReason(reviewSession.close_reason)}</strong>
              </div>

              <div>
                <span>Program</span>
                <strong>{reviewSession.participants?.programs?.name || "-"}</strong>
              </div>

              <div>
                <span>Happy Scores</span>
                <strong>
                  In: {reviewSession.happy_score_in ?? "-"} / Out:{" "}
                  {reviewSession.happy_score_out ?? "-"}
                </strong>
              </div>
            </div>

            {reviewLoading ? (
              <p className="muted">Loading review options...</p>
            ) : (
              <form onSubmit={handleResolveSession}>
                <div className="review-mode-grid">
                  <button
                    type="button"
                    className={
                      reviewForm.mode === "selected_schedules"
                        ? "review-mode-card review-mode-card--active"
                        : "review-mode-card"
                    }
                    onClick={() =>
                      updateReviewField("mode", "selected_schedules")
                    }
                  >
                    <CheckCircle size={20} />
                    <strong>Approve for Schedule</strong>
                    <span>
                      Use this when the time belongs to one of the listed
                      schedules.
                    </span>
                  </button>

                  <button
                    type="button"
                    className={
                      reviewForm.mode === "unassigned"
                        ? "review-mode-card review-mode-card--active"
                        : "review-mode-card"
                    }
                    onClick={() => updateReviewField("mode", "unassigned")}
                  >
                    <AlertTriangle size={20} />
                    <strong>Send to Unassigned Hours</strong>
                    <span>
                      Use this when the participant worked, but staff should
                      assign the service category later.
                    </span>
                  </button>

                  <button
                    type="button"
                    className={
                      reviewForm.mode === "void"
                        ? "review-mode-card review-mode-card--danger review-mode-card--active"
                        : "review-mode-card review-mode-card--danger"
                    }
                    onClick={() => updateReviewField("mode", "void")}
                  >
                    <EyeOff size={20} />
                    <strong>Do Not Count</strong>
                    <span>
                      Use this for tests or incorrect clock sessions.
                    </span>
                  </button>
                </div>

                <div className="review-time-card">
                  <div className="card-header">
                    <div>
                      <h3>Confirm Time</h3>
                      <p className="muted">
                        Edit these times if staff confirmed a different clock
                        in or clock out.
                      </p>
                    </div>
                  </div>

                  <div className="form-grid">
                    <Input
                      id="review-clock-in"
                      label="Clock In"
                      type="datetime-local"
                      value={reviewForm.clock_in_at}
                      onChange={(event) =>
                        updateReviewField("clock_in_at", event.target.value)
                      }
                      required
                    />

                    <Input
                      id="review-clock-out"
                      label="Clock Out"
                      type="datetime-local"
                      value={reviewForm.clock_out_at}
                      onChange={(event) =>
                        updateReviewField("clock_out_at", event.target.value)
                      }
                      required
                    />

                    <Select
                      id="review-happy-score-out"
                      label="Happy Score Out"
                      value={reviewForm.happy_score_out}
                      onChange={(event) =>
                        updateReviewField("happy_score_out", event.target.value)
                      }
                    >
                      <option value="">None</option>
                      {Array.from({ length: 10 }, (_, index) => (
                        <option key={index + 1} value={index + 1}>
                          {index + 1}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="form-actions">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={refreshReviewScheduleMatches}
                      disabled={reviewLoading || saving}
                    >
                      <RefreshCcw size={17} />
                      {reviewLoading ? "Checking..." : "Refresh Schedule Matches"}
                    </Button>
                  </div>
                </div>

                {reviewForm.mode === "selected_schedules" && (
                  <div className="review-schedule-list">
                    <div className="card-header">
                      <div>
                        <h3>Matching Schedules</h3>
                        <p className="muted">
                          Select the schedule that should receive attendance and
                          service hours. If you edit the time, refresh matches.
                        </p>
                      </div>
                    </div>

                    {reviewSchedules.length === 0 ? (
                      <div className="empty-state">
                        <p>No matching schedules were found for this time.</p>
                      </div>
                    ) : (
                      reviewSchedules.map((schedule) => {
                        const shift = schedule.scheduled_shifts;
                        const checked = reviewForm.selected_schedule_ids.includes(
                          schedule.scheduled_shift_id
                        );

                        return (
                          <label
                            key={schedule.scheduled_shift_id}
                            className={
                              checked
                                ? "review-schedule-card review-schedule-card--selected"
                                : "review-schedule-card"
                            }
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleReviewSchedule(schedule.scheduled_shift_id)
                              }
                            />

                            <div>
                              <strong>{shift?.title || "Untitled Schedule"}</strong>
                              <span>{formatScheduleRange(schedule)}</span>
                            </div>
                          </label>
                        );
                      })
                    )}
                  </div>
                )}

                <div
                  className={
                    reviewForm.mode === "void"
                      ? "review-consequence review-consequence--danger"
                      : "review-consequence"
                  }
                >
                  <strong>What happens next</strong>
                  <span>{getReviewConsequenceText()}</span>
                </div>

                <label className="field field--full">
                  <span className="field__label">
                    {reviewForm.mode === "void" ||
                    reviewForm.mode === "unassigned"
                      ? "Note Required"
                      : "Note"}
                  </span>
                  <textarea
                    className="input textarea"
                    value={reviewForm.notes}
                    onChange={(event) =>
                      updateReviewField("notes", event.target.value)
                    }
                    placeholder={
                      reviewForm.mode === "void"
                        ? "Example: Test clock session."
                        : "Example: Staff confirmed the time and schedule."
                    }
                    required={
                      reviewForm.mode === "void" ||
                      reviewForm.mode === "unassigned"
                    }
                  />
                </label>

                <div className="form-actions">
                  <Button
                    type="submit"
                    disabled={saving}
                    variant={reviewForm.mode === "void" ? "danger" : "primary"}
                  >
                    <Save size={17} />
                    {saving ? "Saving..." : "Save Review"}
                  </Button>

                  <Button type="button" variant="secondary" onClick={closeReviewForm}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </Card>
        </div>
      )}

      <Card>
        <div className="card-header">
          <div>
            <h3>Sessions</h3>
            <p className="muted">
              {loading
                ? "Loading sessions..."
                : `${filteredSessions.length} session(s) found.`}
            </p>
          </div>
        </div>

        <div className="open-session-list">
          {!loading && filteredSessions.length === 0 && (
            <div className="empty-state">
              <p>No sessions found.</p>
            </div>
          )}

          {filteredSessions.map((session) => (
            <div key={session.id} className="open-session-card">
              <div className="open-session-card__main">
                <div className="open-session-card__icon">
                  {session.status === "needs_review" ? (
                    <AlertTriangle size={22} />
                  ) : (
                    <Clock size={22} />
                  )}
                </div>

                <div>
                  <h3>{getParticipantName(session)}</h3>

                  <p className="muted">
                    {session.participants?.programs?.name || "No program"}
                  </p>
                </div>
              </div>

              <div className="open-session-card__meta">
                <div>
                  <span>Date</span>
                  <strong>{formatDate(session.session_date)}</strong>
                </div>

                <div>
                  <span>Clock In</span>
                  <strong>{formatTime(session.clock_in_at)}</strong>
                </div>

                <div>
                  <span>{session.clock_out_at ? "Duration" : "Open Time"}</span>
                  <strong>{calculateOpenHours(session)} hrs</strong>
                </div>

                <div>
                  <span>Status</span>
                  <Badge variant={getStatusVariant(session.status)}>
                    {formatStatus(session.status)}
                  </Badge>
                </div>
              </div>

              {alerts[session.id] && <Badge variant="danger">{alerts[session.id]}</Badge>}
              {session.automation_review && (
                <p><strong>{warningLabels[session.automation_review]}</strong> ? Verify the actual times before approving.</p>
              )}
              {session.close_reason && (
                <p className="muted">
                  <strong>Reason:</strong> {formatCloseReason(session.close_reason)}
                </p>
              )}

              {session.notes && (
                <p className="muted">
                  <strong>Notes:</strong> {session.notes}
                </p>
              )}

              <div className="open-session-card__actions">
                {session.status === "open" && (
                  <Button
                    variant="secondary"
                    onClick={() => openCloseForm(session)}
                  >
                    Close Session
                  </Button>
                )}

                {session.status === "needs_review" && (
                  <Button
                    variant="secondary"
                    onClick={() => openReviewForm(session)}
                  >
                    Review & Resolve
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

export default OpenClockSessionsPage;
