import { useEffect, useEffectEvent, useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarCheck,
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

function ClockPage() {
  const [participants, setParticipants] = useState([]);
  const [openSessions, setOpenSessions] = useState([]);
  const [todayScheduleMatches, setTodayScheduleMatches] = useState([]);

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

  const bestScheduleMatch = useMemo(() => {
    if (todayScheduleMatches.length === 0) return null;

    const now = new Date();

    const validMatches = todayScheduleMatches
      .map((match) => {
        const shift = match.scheduled_shifts;

        if (!shift) return null;

        const range = buildDateTimeRange(
          shift.shift_date,
          shift.start_time,
          shift.end_time
        );

        if (!range.startAt || !range.endAt) return null;

        const distanceFromStart = Math.abs(
          now.getTime() - range.startAt.getTime()
        );

        return {
          ...match,
          startAt: range.startAt,
          endAt: range.endAt,
          distanceFromStart,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.distanceFromStart - b.distanceFromStart);

    return validMatches[0] || null;
  }, [todayScheduleMatches]);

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
        title: "Unable to load participants",
        message: "Please refresh the page or ask an admin for help.",
      });
    } else {
      setParticipants(participantsResult.data || []);
    }

    if (sessionsResult.error) {
      console.error("Error loading open clock sessions:", sessionsResult.error);
      showPopup({
        type: "error",
        title: "Unable to load open sessions",
        message: "Please refresh the page or ask an admin for help.",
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
        title: "Unable to check schedule",
        message: "The schedule could not be loaded. Please try again.",
      });
      setTodayScheduleMatches([]);
      setScheduleLoading(false);
      return;
    }

    setTodayScheduleMatches(data || []);
    setScheduleLoading(false);
  }

  const loadInitialData = useEffectEvent(loadData);
  const loadParticipantSchedules = useEffectEvent(loadSchedulesForParticipant);

  useEffect(() => {
    document.title = "Clock In / Out | GaitWay Internal";
    const loadTimer = window.setTimeout(loadInitialData, 0);

    return () => window.clearTimeout(loadTimer);
  }, []);

  useEffect(() => {
    if (!selectedParticipantId) {
      const clearTimer = window.setTimeout(() => {
        setTodayScheduleMatches([]);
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
    setTodayScheduleMatches([]);
  }

  function validateForm() {
    if (!selectedParticipant) {
      showPopup({
        type: "warning",
        title: "Select a participant",
        message: "Choose the participant before continuing.",
      });
      return false;
    }

    if (!pin.trim()) {
      showPopup({
        type: "warning",
        title: "PIN required",
        message: "Enter the participant PIN.",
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
        message: "Please check the PIN and try again.",
      });
      return false;
    }

    if (!happyScore) {
      showPopup({
        type: "warning",
        title: "Happy Score required",
        message: "Select a Happy Score before continuing.",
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
        title: "Already checked in",
        message: "This participant is already checked in.",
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
      console.error("Clock session open error:", result.error);

      if (result.code === "already_open") {
        showPopup({
          type: "warning",
          title: "Already checked in",
          message: "This participant is already checked in.",
        });
      } else {
        showPopup({
          type: "error",
          title: "Clock in failed",
          message: "Please try again or ask an admin for help.",
        });
      }

      await loadData();
      return;
    }

    showPopup({
      type: "success",
      title: "Clock in complete",
      message: `${selectedParticipant.first_name} ${selectedParticipant.last_name} is now checked in.`,
    });

    resetForm();
    await loadData();
  }

  async function handleClockOut() {
    if (!validateForm()) return;

    if (!activeSessionForParticipant) {
      showPopup({
        type: "warning",
        title: "Not checked in",
        message: "This participant is not currently checked in.",
      });
      return;
    }

    setSubmitting(true);

    const result = await closeClockSession({
      sessionId: activeSessionForParticipant.id,
      happyScoreOut: Number(happyScore),
      closeReason: "staff_clock_page",
    });

    setSubmitting(false);

    if (!result.success && !result.needsReview) {
      console.error("Clock session close error:", result.error);

      showPopup({
        type: "error",
        title: "Clock out failed",
        message: "Please try again or ask an admin for help.",
      });

      await loadData();
      return;
    }

    if (result.needsReview) {
      showPopup({
        type: "warning",
        title: "Clock out saved",
        message:
          "This session needs staff review before the hours are finalized.",
      });
    } else {
      showPopup({
        type: "success",
        title: "Clock out complete",
        message: `${selectedParticipant.first_name} ${selectedParticipant.last_name} is now checked out.`,
      });
    }

    resetForm();
    await loadData();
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
    if (scheduleLoading) return "Checking schedule...";

    if (!selectedParticipant) {
      return "Select a participant to see their schedule.";
    }

    if (!bestScheduleMatch) {
      return "No schedule found for this participant right now.";
    }

    return "Schedule found.";
  }

  function getActionLabel() {
    if (activeSessionForParticipant) {
      return submitting ? "Processing..." : "Clock Out";
    }

    return submitting ? "Processing..." : "Clock In";
  }

  return (
    <div className="page">
      {popup.open && (
        <div className="kiosk-popup-backdrop" role="presentation">
          <div
            className={`kiosk-popup kiosk-popup--${popup.type}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="clock-popup-title"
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
                <CheckCircle2 size={28} />
              ) : (
                <AlertCircle size={28} />
              )}
            </div>

            <div>
              <h3 id="clock-popup-title">{popup.title}</h3>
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

      <div className="page__header">
        <div>
          <p className="eyebrow">Staff Clock</p>
          <h2>Clock In / Out</h2>
          <p className="muted">
            Staff can check participants in or out from this page.
          </p>
        </div>

        <Button variant="secondary" onClick={loadData} disabled={loading}>
          <RefreshCcw size={17} />
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      <div className="clock-grid">
        <Card className="clock-card">
          <div className="clock-card__icon">
            <Clock size={26} />
          </div>

          <h3>Participant Clock</h3>

          <p className="muted">
            Select a participant, enter their PIN, choose a Happy Score, then
            continue.
          </p>

          {selectedParticipant && (
            <div className="selected-participant-box">
              <strong>
                {selectedParticipant.participant_code} ·{" "}
                {selectedParticipant.first_name} {selectedParticipant.last_name}
              </strong>

              <span>{selectedParticipant.programs?.name || "No program"}</span>

              {activeSessionForParticipant ? (
                <>
                  <Badge variant="success">
                    Checked in at{" "}
                    {formatTime(activeSessionForParticipant.clock_in_at)}
                  </Badge>
                  <span>
                    Open for {calculateOpenHours(activeSessionForParticipant)} hrs
                  </span>
                </>
              ) : (
                <Badge variant="warning">Not checked in</Badge>
              )}
            </div>
          )}

          <div className="schedule-preview">
            <div className="schedule-preview__header">
              <CalendarCheck size={18} />
              <strong>Schedule</strong>
            </div>

            <p className="muted">{getScheduleStatusText()}</p>

            {bestScheduleMatch && (
              <div className="schedule-preview__box">
                <div>
                  <strong>{bestScheduleMatch.scheduled_shifts.title}</strong>
                  <span>
                    {formatTime(bestScheduleMatch.startAt)} -{" "}
                    {formatTime(bestScheduleMatch.endAt)}
                  </span>
                </div>

                {bestScheduleMatch.scheduled_shifts.scheduled_service_blocks
                  ?.length > 0 && (
                  <div className="clock-service-blocks">
                    {bestScheduleMatch.scheduled_shifts.scheduled_service_blocks.map(
                      (block) => (
                        <div key={block.id} className="clock-service-block">
                          <strong>{block.service_categories?.name}</strong>
                          <span>
                            {formatTime(block.start_time)} -{" "}
                            {formatTime(block.end_time)}
                          </span>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="form-grid">
            <Select
              id="participant"
              label="Participant"
              value={selectedParticipantId}
              onChange={(event) => {
                setSelectedParticipantId(event.target.value);
                setPin("");
                setHappyScore("");
              }}
            >
              <option value="">Select participant</option>
              {participants.map((participant) => (
                <option key={participant.id} value={participant.id}>
                  {participant.participant_code} - {participant.first_name}{" "}
                  {participant.last_name}
                </option>
              ))}
            </Select>

            <Input
              id="pin"
              label="Participant PIN"
              type="password"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              placeholder="Enter PIN"
            />

            <Select
              id="happy-score"
              label={activeSessionForParticipant ? "Happy Score Out" : "Happy Score In"}
              value={happyScore}
              onChange={(event) => setHappyScore(event.target.value)}
            >
              <option value="">Select score</option>
              {Array.from({ length: 10 }, (_, index) => (
                <option key={index + 1} value={index + 1}>
                  {index + 1}
                </option>
              ))}
            </Select>
          </div>

          <div className="clock-actions">
            {activeSessionForParticipant ? (
              <Button
                variant="secondary"
                onClick={handleClockOut}
                disabled={submitting || loading}
              >
                <LogOut size={18} />
                {getActionLabel()}
              </Button>
            ) : (
              <Button onClick={handleClockIn} disabled={submitting || loading}>
                <LogIn size={18} />
                {getActionLabel()}
              </Button>
            )}
          </div>
        </Card>

        <Card>
          <div className="card-header">
            <div>
              <p className="eyebrow">Live Status</p>
              <h3>Currently Checked In</h3>
            </div>

            <Badge variant="success">{openSessions.length}</Badge>
          </div>

          {openSessions.length === 0 ? (
            <p className="muted">No participants are currently checked in.</p>
          ) : (
            <div className="active-list">
              {openSessions.map((session) => (
                <div key={session.id} className="active-item">
                  <div>
                    <strong>
                      {session.participants?.participant_code} ·{" "}
                      {session.participants?.first_name}{" "}
                      {session.participants?.last_name}
                    </strong>

                    <span>
                      Checked in at {formatTime(session.clock_in_at)} · Happy
                      Score In: {session.happy_score_in ?? "-"}
                    </span>

                    <span>
                      Open for {calculateOpenHours(session)} hrs ·{" "}
                      {session.participants?.programs?.name || "No program"}
                    </span>
                  </div>

                  <Badge variant="success">Open</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export default ClockPage;
