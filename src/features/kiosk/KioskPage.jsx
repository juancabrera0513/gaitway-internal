import { useEffect, useEffectEvent, useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  RefreshCcw,
  X,
} from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { closeClockSession, openClockSession } from "../../lib/clockSessions";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";
import Badge from "../../components/ui/Badge";
import { useAuth } from "../../context/useAuth";

const emptyPopup = {
  open: false,
  type: "success",
  title: "",
  message: "",
  confirmLabel: "OK",
  cancelLabel: "",
  onConfirm: null,
};

function buildDateTime(dateString, timeString) {
  if (!dateString || !timeString) return null;

  const [year, month, day] = dateString.split("-").map(Number);
  const [hour, minute] = timeString.split(":").map(Number);

  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

function buildDateTimeRange(dateString, startTimeString, endTimeString) {
  const startAt = buildDateTime(dateString, startTimeString);
  let endAt = buildDateTime(dateString, endTimeString);

  if (startAt && endAt && endAt <= startAt) {
    endAt = new Date(endAt.getTime() + 24 * 60 * 60 * 1000);
  }

  return { startAt, endAt };
}

function KioskPage() {
  const { signOut } = useAuth();

  const [participants, setParticipants] = useState([]);
  const [openSessions, setOpenSessions] = useState([]);
  const [scheduleMatches, setScheduleMatches] = useState([]);

  const [selectedParticipantId, setSelectedParticipantId] = useState("");
  const [pin, setPin] = useState("");
  const [happyScore, setHappyScore] = useState("");

  const [loading, setLoading] = useState(true);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [popup, setPopup] = useState(emptyPopup);

  const selectedParticipant = useMemo(() => {
    return participants.find(
      (participant) => participant.id === selectedParticipantId
    );
  }, [participants, selectedParticipantId]);

  const activeSessionForParticipant = useMemo(() => {
    if (!selectedParticipantId) return null;

    return openSessions.find(
      (session) => session.participant_id === selectedParticipantId
    );
  }, [openSessions, selectedParticipantId]);

  const todaysSchedules = useMemo(() => {
    const today = todayDateString();

    return scheduleMatches
      .filter((row) => row.scheduled_shifts?.shift_date === today)
      .sort((a, b) =>
        String(a.scheduled_shifts?.start_time || "").localeCompare(
          String(b.scheduled_shifts?.start_time || "")
        )
      );
  }, [scheduleMatches]);

  const nextSchedule = useMemo(() => {
    if (scheduleMatches.length === 0) return null;

    const now = new Date();

    const scheduleOptions = scheduleMatches
      .map((match) => {
        const shift = match.scheduled_shifts;

        if (!shift) return null;

        const range = buildDateTimeRange(
          shift.shift_date,
          shift.start_time,
          shift.end_time
        );

        if (!range.startAt || !range.endAt) return null;

        return {
          ...match,
          startAt: range.startAt,
          endAt: range.endAt,
          distanceFromNow: Math.abs(now.getTime() - range.startAt.getTime()),
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.distanceFromNow - b.distanceFromNow);

    return scheduleOptions[0] || null;
  }, [scheduleMatches]);

  async function loadData() {
    setLoading(true);

    const [participantsResult, sessionsResult] = await Promise.all([
      supabase
        .from("participants")
        .select(
          `
          id,
          participant_code,
          first_name,
          last_name,
          kiosk_pin,
          status,
          programs (
            name
          )
        `
        )
        .eq("status", "active")
        .order("participant_code", { ascending: true }),

      supabase
        .from("participant_clock_sessions")
        .select(
          `
          id,
          participant_id,
          session_date,
          clock_in_at,
          happy_score_in,
          status,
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
        .eq("status", "open")
        .order("clock_in_at", { ascending: false }),
    ]);

    if (participantsResult.error) {
      console.error("Error loading participants:", participantsResult.error);
      showPopup({
        type: "error",
        title: "Something went wrong",
        message: "Please ask staff for help.",
      });
    } else {
      setParticipants(participantsResult.data || []);
    }

    if (sessionsResult.error) {
      console.error("Error loading open sessions:", sessionsResult.error);
      showPopup({
        type: "error",
        title: "Something went wrong",
        message: "Please ask staff for help.",
      });
    } else {
      setOpenSessions(sessionsResult.data || []);
    }

    setLoading(false);
  }

  async function loadSchedulesForParticipant(participantId) {
    setScheduleLoading(true);

    const today = todayDateString();
    const yesterday = addDaysToDateString(today, -1);
    const tomorrow = addDaysToDateString(today, 1);

    const { data, error } = await supabase
      .from("scheduled_shift_participants")
      .select(
        `
        id,
        status,
        scheduled_shift_id,
        scheduled_shifts!inner (
          id,
          title,
          shift_date,
          start_time,
          end_time,
          location,
          is_cancelled,
          staff_members (
            full_name
          ),
          scheduled_service_blocks (
            id,
            start_time,
            end_time,
            service_categories (
              name
            ),
            lesson_topics (
              name
            ),
            staff_members (
              full_name
            )
          )
        )
      `
      )
      .eq("participant_id", participantId)
      .gte("scheduled_shifts.shift_date", yesterday)
      .lte("scheduled_shifts.shift_date", tomorrow)
      .eq("scheduled_shifts.is_cancelled", false)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Error loading participant schedules:", error);
      showPopup({
        type: "error",
        title: "Schedule unavailable",
        message: "Please ask staff for help.",
      });
      setScheduleMatches([]);
      setScheduleLoading(false);
      return;
    }

    setScheduleMatches(data || []);
    setScheduleLoading(false);
  }

  const loadInitialData = useEffectEvent(loadData);
  const loadParticipantSchedules = useEffectEvent(loadSchedulesForParticipant);

  useEffect(() => {
    document.title = "Kiosk | GaitWay";
    const loadTimer = window.setTimeout(loadInitialData, 0);

    return () => window.clearTimeout(loadTimer);
  }, []);

  useEffect(() => {
    if (!selectedParticipantId) {
      const clearTimer = window.setTimeout(() => {
        setScheduleMatches([]);
      }, 0);

      return () => window.clearTimeout(clearTimer);
    }

    const loadTimer = window.setTimeout(
      () => loadParticipantSchedules(selectedParticipantId),
      0
    );

    return () => window.clearTimeout(loadTimer);
  }, [selectedParticipantId]);

  function resetForm() {
    setSelectedParticipantId("");
    setPin("");
    setHappyScore("");
    setScheduleMatches([]);
  }

  function validateForm() {
    if (!selectedParticipant) {
      showPopup({
        type: "warning",
        title: "Choose your name",
        message: "Please select your name before continuing.",
      });
      return false;
    }

    if (!pin.trim()) {
      showPopup({
        type: "warning",
        title: "Enter your PIN",
        message: "Please enter your PIN before continuing.",
      });
      return false;
    }

    if (
      selectedParticipant.kiosk_pin &&
      pin.trim() !== selectedParticipant.kiosk_pin
    ) {
      showPopup({
        type: "error",
        title: "Incorrect PIN",
        message: "Please check your PIN or ask staff for help.",
      });
      return false;
    }

    if (!happyScore) {
      showPopup({
        type: "warning",
        title: "Choose a Happy Score",
        message: "Please choose a number before continuing.",
      });
      return false;
    }

    return true;
  }

  function todayDateString() {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
  }

  function addDaysToDateString(dateString, days) {
    const [year, month, day] = dateString.split("-").map(Number);
    const date = new Date(year, month - 1, day);

    date.setDate(date.getDate() + days);

    const nextYear = date.getFullYear();
    const nextMonth = String(date.getMonth() + 1).padStart(2, "0");
    const nextDay = String(date.getDate()).padStart(2, "0");

    return `${nextYear}-${nextMonth}-${nextDay}`;
  }

  function showPopup(options) {
    setPopup({
      ...emptyPopup,
      open: true,
      ...options,
    });
  }

  function closePopup() {
    setPopup(emptyPopup);
  }

  async function confirmPopup() {
    const callback = popup.onConfirm;
    closePopup();

    if (typeof callback === "function") {
      await callback();
    }
  }

  async function handleClockIn() {
    if (!validateForm()) return;

    if (activeSessionForParticipant) {
      showPopup({
        type: "warning",
        title: "You are already checked in",
        message: "Please ask staff if you need help.",
      });
      return;
    }

    setSubmitting(true);

    const result = await openClockSession({
      participantId: selectedParticipant.id,
      happyScoreIn: Number(happyScore),
    });

    setSubmitting(false);

    if (!result.success) {
      console.error("Kiosk clock in error:", result.error);

      if (result.code === "already_open") {
        showPopup({
          type: "warning",
          title: "You are already checked in",
          message: "Please ask staff if you need help.",
        });
      } else {
        showPopup({
          type: "error",
          title: "Clock in failed",
          message: "Please ask staff for help.",
        });
      }

      await loadData();
      return;
    }

    showPopup({
      type: "success",
      title: "You are checked in",
      message: "Thank you. You are all set.",
    });

    resetForm();
    await loadData();
  }

  async function handleClockOut() {
    if (!validateForm()) return;

    if (!activeSessionForParticipant) {
      showPopup({
        type: "warning",
        title: "You are not checked in",
        message: "Please ask staff if you need help.",
      });
      return;
    }

    setSubmitting(true);

    const result = await closeClockSession({
      sessionId: activeSessionForParticipant.id,
      happyScoreOut: Number(happyScore),
      closeReason: "kiosk",
    });

    setSubmitting(false);

    if (!result.success && !result.needsReview) {
      console.error("Kiosk clock out error:", result.error);

      showPopup({
        type: "error",
        title: "Clock out failed",
        message: "Please ask staff for help.",
      });

      await loadData();
      return;
    }

    if (result.needsReview) {
      showPopup({
        type: "warning",
        title: "Clock out saved",
        message: "Please let staff know before leaving.",
      });
    } else {
      showPopup({
        type: "success",
        title: "You are checked out",
        message: "Thank you. Have a great day.",
      });
    }

    resetForm();
    await loadData();
  }

  function formatDate(value) {
    if (!value) return "-";

    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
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

    if (Number.isNaN(date.getTime())) return "-";

    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  function calculateOpenHours(session) {
    if (!session.clock_in_at) return "0.00";

    const start = new Date(session.clock_in_at);
    const end = new Date();
    const diffMs = end.getTime() - start.getTime();

    if (diffMs <= 0) return "0.00";

    return (diffMs / 1000 / 60 / 60).toFixed(2);
  }

  function getScheduleStatusText() {
    if (scheduleLoading) return "Checking your schedule...";

    if (!selectedParticipant) {
      return "Choose your name to see today’s schedule.";
    }

    if (todaysSchedules.length === 0) {
      return "No schedule is showing for today. Please ask staff if this seems wrong.";
    }

    return "Your schedule is listed below.";
  }

  function getActionLabel() {
    if (activeSessionForParticipant) {
      return submitting ? "Please wait..." : "Clock Out";
    }

    return submitting ? "Please wait..." : "Clock In";
  }

  return (
    <div className="kiosk-page">
      {popup.open && (
        <div className="kiosk-popup-backdrop" role="presentation">
          <div
            className={`kiosk-popup kiosk-popup--${popup.type}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="kiosk-popup-title"
          >
            <button
              type="button"
              className="kiosk-popup__close"
              onClick={closePopup}
              aria-label="Close"
            >
              <X size={18} />
            </button>

            <div className="kiosk-popup__icon">
              {popup.type === "success" ? (
                <CheckCircle2 size={30} />
              ) : (
                <AlertCircle size={30} />
              )}
            </div>

            <div>
              <h3 id="kiosk-popup-title">{popup.title}</h3>
              <p>{popup.message}</p>
            </div>

            <div className="kiosk-popup__actions">
              {popup.cancelLabel && (
                <Button type="button" variant="secondary" onClick={closePopup}>
                  {popup.cancelLabel}
                </Button>
              )}

              <Button type="button" onClick={confirmPopup}>
                {popup.confirmLabel || "OK"}
              </Button>
            </div>
          </div>
        </div>
      )}

      <header className="kiosk-header">
        <div className="kiosk-brand">
          <div className="sidebar__logo sidebar__logo--image">
            <img src="/gaitway-logo.png" alt="GaitWay logo" />
          </div>

          <div>
            <p className="eyebrow">GaitWay</p>
            <h1>Participant Kiosk</h1>
          </div>
        </div>

        <div className="kiosk-header-actions">
          <Button variant="secondary" onClick={loadData} disabled={loading}>
            <RefreshCcw size={17} />
            {loading ? "Refreshing..." : "Refresh"}
          </Button>

          <Button variant="ghost" onClick={signOut}>
            <LogOut size={17} />
            Sign out
          </Button>
        </div>
      </header>

      <main className="kiosk-main">
        <Card className="kiosk-clock-card">
          <div className="kiosk-clock-card__header">
            <div className="kiosk-clock-icon">
              <Clock size={30} />
            </div>

            <div>
              <h2>Clock In / Out</h2>
              <p className="muted">
                Choose your name, enter your PIN, and choose your Happy Score.
              </p>
            </div>
          </div>

          {selectedParticipant && (
            <div className="selected-participant-box">
              <strong>
                {selectedParticipant.participant_code} ·{" "}
                {selectedParticipant.first_name} {selectedParticipant.last_name}
              </strong>

              <span>{selectedParticipant.programs?.name || "Program"}</span>

              {activeSessionForParticipant ? (
                <>
                  <Badge variant="success">
                    Checked in at{" "}
                    {formatTime(activeSessionForParticipant.clock_in_at)}
                  </Badge>
                  <span>
                    You have been checked in for{" "}
                    {calculateOpenHours(activeSessionForParticipant)} hrs.
                  </span>
                </>
              ) : (
                <Badge variant="warning">Not checked in</Badge>
              )}
            </div>
          )}

          <div className="form-grid kiosk-form-grid">
            <Select
              id="kiosk-participant"
              label="Your Name"
              value={selectedParticipantId}
              onChange={(event) => {
                setSelectedParticipantId(event.target.value);
                setPin("");
                setHappyScore("");
              }}
            >
              <option value="">Choose your name</option>
              {participants.map((participant) => (
                <option key={participant.id} value={participant.id}>
                  {participant.participant_code} - {participant.first_name}{" "}
                  {participant.last_name}
                </option>
              ))}
            </Select>

            <Input
              id="kiosk-pin"
              label="PIN"
              type="password"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              placeholder="Enter your PIN"
            />

            <Select
              id="kiosk-happy-score"
              label={activeSessionForParticipant ? "Happy Score Out" : "Happy Score In"}
              value={happyScore}
              onChange={(event) => setHappyScore(event.target.value)}
            >
              <option value="">Choose a number</option>
              {Array.from({ length: 10 }, (_, index) => (
                <option key={index + 1} value={index + 1}>
                  {index + 1}
                </option>
              ))}
            </Select>
          </div>

          <div className="kiosk-action">
            {activeSessionForParticipant ? (
              <Button
                className="kiosk-primary-action"
                variant="secondary"
                onClick={handleClockOut}
                disabled={submitting || loading}
              >
                <LogOut size={22} />
                {getActionLabel()}
              </Button>
            ) : (
              <Button
                className="kiosk-primary-action"
                onClick={handleClockIn}
                disabled={submitting || loading}
              >
                <LogIn size={22} />
                {getActionLabel()}
              </Button>
            )}
          </div>
        </Card>

        <Card className="kiosk-schedule-card">
          <div className="card-header">
            <div>
              <p className="eyebrow">Today</p>
              <h3>Your Schedule</h3>
              <p className="muted">{getScheduleStatusText()}</p>
            </div>

            <CalendarDays size={24} />
          </div>

          {!selectedParticipant && (
            <div className="empty-state">
              <p>Choose your name to view your schedule.</p>
            </div>
          )}

          {selectedParticipant && scheduleLoading && (
            <div className="empty-state">
              <p>Checking your schedule...</p>
            </div>
          )}

          {selectedParticipant && !scheduleLoading && todaysSchedules.length === 0 && (
            <div className="empty-state">
              <p>No schedule is showing for today.</p>
            </div>
          )}

          {selectedParticipant && !scheduleLoading && todaysSchedules.length > 0 && (
            <div className="kiosk-schedule-list">
              {todaysSchedules.map((row) => {
                const shift = row.scheduled_shifts;

                return (
                  <div key={row.id} className="kiosk-schedule-item">
                    <div>
                      <strong>{shift.title}</strong>
                      <span>
                        {formatDate(shift.shift_date)} ·{" "}
                        {formatTime(shift.start_time)} -{" "}
                        {formatTime(shift.end_time)}
                      </span>

                      {shift.location && <span>{shift.location}</span>}
                    </div>

                    {shift.scheduled_service_blocks?.length > 0 && (
                      <div className="kiosk-activity-list">
                        {shift.scheduled_service_blocks.map((block) => (
                          <div key={block.id} className="kiosk-activity-pill">
                            <strong>
                              {block.service_categories?.name || "Activity"}
                            </strong>
                            <span>
                              {formatTime(block.start_time)} -{" "}
                              {formatTime(block.end_time)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {selectedParticipant && nextSchedule && (
            <div className="kiosk-help-note">
              <strong>Need help?</strong>
              <span>Please ask a staff member.</span>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}

export default KioskPage;
