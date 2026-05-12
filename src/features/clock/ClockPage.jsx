import { useEffect, useMemo, useState } from "react";
import { CalendarCheck, Clock, LogIn, LogOut, RefreshCcw } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { recalculateAttendanceServiceHours } from "../../lib/serviceHours";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";
import Badge from "../../components/ui/Badge";

const GRACE_PERIOD_MINUTES = 15;

function ClockPage() {
  const [participants, setParticipants] = useState([]);
  const [activeRecords, setActiveRecords] = useState([]);
  const [todayScheduleMatches, setTodayScheduleMatches] = useState([]);
  const [selectedParticipantId, setSelectedParticipantId] = useState("");
  const [pin, setPin] = useState("");
  const [happyScore, setHappyScore] = useState("");
  const [loading, setLoading] = useState(true);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const selectedParticipant = useMemo(() => {
    return participants.find(
      (participant) => participant.id === selectedParticipantId
    );
  }, [participants, selectedParticipantId]);

  const activeRecordForParticipant = useMemo(() => {
    if (!selectedParticipantId) return null;

    return activeRecords.find(
      (record) => record.participant_id === selectedParticipantId
    );
  }, [activeRecords, selectedParticipantId]);

  const bestScheduleMatch = useMemo(() => {
    if (todayScheduleMatches.length === 0) return null;

    const now = new Date();

    const validMatches = todayScheduleMatches
      .map((match) => {
        const shift = match.scheduled_shifts;

        if (!shift) return null;

        const startAt = buildDateTime(shift.shift_date, shift.start_time);
        const endAt = buildDateTime(shift.shift_date, shift.end_time);

        if (!startAt || !endAt) return null;

        const graceStartAt = addMinutes(startAt, -GRACE_PERIOD_MINUTES);
        const graceEndAt = addMinutes(endAt, GRACE_PERIOD_MINUTES);

        const isInsideGraceWindow = now >= graceStartAt && now <= graceEndAt;
        const distanceFromStart = Math.abs(now.getTime() - startAt.getTime());

        return {
          ...match,
          startAt,
          endAt,
          graceStartAt,
          graceEndAt,
          isInsideGraceWindow,
          distanceFromStart,
        };
      })
      .filter(Boolean)
      .sort((a, b) => {
        if (a.isInsideGraceWindow && !b.isInsideGraceWindow) return -1;
        if (!a.isInsideGraceWindow && b.isInsideGraceWindow) return 1;

        return a.distanceFromStart - b.distanceFromStart;
      });

    return validMatches[0] || null;
  }, [todayScheduleMatches]);

  useEffect(() => {
    document.title = "Clock In / Out | GaitWay Internal";
    loadData();
  }, []);

  useEffect(() => {
    if (!selectedParticipantId) {
      setTodayScheduleMatches([]);
      return;
    }

    loadTodaySchedulesForParticipant(selectedParticipantId);
  }, [selectedParticipantId]);

  async function loadData() {
    setLoading(true);

    const [participantsResult, activeRecordsResult] = await Promise.all([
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
          participants (
            participant_code,
            first_name,
            last_name
          ),
          scheduled_shifts (
            title,
            shift_date,
            start_time,
            end_time
          )
        `
        )
        .eq("clock_status", "clocked_in")
        .order("clock_in_at", { ascending: false }),
    ]);

    if (participantsResult.error) {
      console.error("Error loading participants:", participantsResult.error);
      alert(participantsResult.error.message);
    } else {
      setParticipants(participantsResult.data || []);
    }

    if (activeRecordsResult.error) {
      console.error("Error loading active records:", activeRecordsResult.error);
      alert(activeRecordsResult.error.message);
    } else {
      setActiveRecords(activeRecordsResult.data || []);
    }

    setLoading(false);
  }

  async function loadTodaySchedulesForParticipant(participantId) {
    setScheduleLoading(true);

    const today = todayDateString();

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
      .eq("scheduled_shifts.shift_date", today)
      .eq("scheduled_shifts.is_cancelled", false)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Error loading participant schedules:", error);
      alert(error.message);
      setTodayScheduleMatches([]);
      setScheduleLoading(false);
      return;
    }

    setTodayScheduleMatches(data || []);
    setScheduleLoading(false);
  }

  function resetForm() {
    setSelectedParticipantId("");
    setPin("");
    setHappyScore("");
    setTodayScheduleMatches([]);
  }

  function validateForm() {
    if (!selectedParticipant) {
      alert("Please select a participant.");
      return false;
    }

    if (!pin.trim()) {
      alert("Please enter the participant PIN.");
      return false;
    }

    if (
      selectedParticipant.kiosk_pin &&
      pin.trim() !== selectedParticipant.kiosk_pin
    ) {
      alert("Incorrect PIN.");
      return false;
    }

    if (!happyScore) {
      alert("Please select a Happy Score.");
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

  function addMinutes(date, minutes) {
    return new Date(date.getTime() + minutes * 60 * 1000);
  }

  function buildDateTime(dateString, timeString) {
    if (!dateString || !timeString) return null;

    const [year, month, day] = dateString.split("-").map(Number);
    const [hour, minute] = timeString.split(":").map(Number);

    return new Date(year, month - 1, day, hour, minute, 0, 0);
  }

  function getValidScheduleForClockIn() {
    if (!bestScheduleMatch) return null;

    if (!bestScheduleMatch.isInsideGraceWindow) return null;

    return bestScheduleMatch;
  }

  async function handleClockIn() {
    if (!validateForm()) return;

    if (activeRecordForParticipant) {
      alert("This participant is already clocked in.");
      return;
    }

    setSubmitting(true);

    const scheduleMatch = getValidScheduleForClockIn();

    const scheduleId = scheduleMatch?.scheduled_shift_id || null;
    const scheduleParticipantId = scheduleMatch?.id || null;
    const status = scheduleId ? "present" : "make_up";

    const { error } = await supabase.from("attendance_records").insert({
      participant_id: selectedParticipant.id,
      scheduled_shift_id: scheduleId,
      attendance_date: todayDateString(),
      clock_in_at: new Date().toISOString(),
      happy_score_in: Number(happyScore),
      status,
      clock_status: "clocked_in",
    });

    if (error) {
      setSubmitting(false);
      console.error("Clock in error:", error);
      alert(error.message);
      return;
    }

    if (scheduleParticipantId) {
      await supabase
        .from("scheduled_shift_participants")
        .update({ status: "present" })
        .eq("id", scheduleParticipantId);
    }

    setSubmitting(false);

    const statusMessage =
      status === "present"
        ? `Clocked in for ${scheduleMatch.scheduled_shifts.title}.`
        : "No valid schedule found within the grace period. Marked as make-up.";

    alert(
      `${selectedParticipant.first_name} ${selectedParticipant.last_name} has been clocked in. ${statusMessage}`
    );

    resetForm();
    await loadData();
  }

  async function handleClockOut() {
    if (!validateForm()) return;

    if (!activeRecordForParticipant) {
      alert("This participant is not currently clocked in.");
      return;
    }

    setSubmitting(true);

    const clockOutAt = new Date().toISOString();

    const { data: updatedRecord, error } = await supabase
      .from("attendance_records")
      .update({
        clock_out_at: clockOutAt,
        happy_score_out: Number(happyScore),
        clock_status: "clocked_out",
      })
      .eq("id", activeRecordForParticipant.id)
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
        clock_status
      `
      )
      .single();

    if (error) {
      setSubmitting(false);
      console.error("Clock out error:", error);
      alert(error.message);
      return;
    }

    const recalculationResult = await recalculateAttendanceServiceHours(
      updatedRecord.id
    );

    if (!recalculationResult.success) {
      console.error("Service hours recalculation failed:", {
        message: recalculationResult.error?.message,
        details: recalculationResult.error?.details,
        hint: recalculationResult.error?.hint,
        code: recalculationResult.error?.code,
      });

      alert(
        "Clock out was saved, but service hours could not be updated. Please review this record in Attendance."
      );
    }

    setSubmitting(false);

    alert(
      `${selectedParticipant.first_name} ${selectedParticipant.last_name} has been clocked out.`
    );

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

  function getRecordLabel(record) {
    if (record?.scheduled_shift_id) {
      return record.scheduled_shifts?.title || "Scheduled Shift";
    }

    return "Unscheduled / Make-Up Shift";
  }

  function getScheduleStatusText() {
    if (scheduleLoading) return "Checking schedule...";

    if (!selectedParticipant) {
      return "Select a participant to check today’s schedule.";
    }

    if (!bestScheduleMatch) {
      return "No schedule found for this participant today.";
    }

    if (bestScheduleMatch.isInsideGraceWindow) {
      return "Valid schedule found. Clock in will be marked as present.";
    }

    return "Schedule found for today, but current time is outside the grace period.";
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Participant Kiosk</p>
          <h2>Clock In / Clock Out</h2>
        </div>

        <Button variant="secondary" onClick={loadData}>
          <RefreshCcw size={17} />
          Refresh
        </Button>
      </div>

      <div className="clock-grid">
        <Card className="clock-card">
          <div className="clock-card__icon">
            <Clock size={26} />
          </div>

          <h3>Participant Time Clock</h3>

          <p className="muted">
            Select the participant, enter their PIN, choose a Happy Score, then
            clock in or out.
          </p>

          {selectedParticipant && (
            <div className="selected-participant-box">
              <strong>
                {selectedParticipant.participant_code} ·{" "}
                {selectedParticipant.first_name} {selectedParticipant.last_name}
              </strong>

              <span>{selectedParticipant.programs?.name || "No program"}</span>

              {activeRecordForParticipant ? (
                <>
                  <Badge variant="success">
                    Clocked in at{" "}
                    {formatTime(activeRecordForParticipant.clock_in_at)}
                  </Badge>
                  <span>{getRecordLabel(activeRecordForParticipant)}</span>
                </>
              ) : (
                <Badge variant="warning">Not clocked in</Badge>
              )}
            </div>
          )}

          <div className="schedule-preview">
            <div className="schedule-preview__header">
              <CalendarCheck size={18} />
              <strong>Today’s Schedule Check</strong>
            </div>

            <p className="muted">{getScheduleStatusText()}</p>

            {bestScheduleMatch && (
              <div className="schedule-preview__box">
                <div>
                  <strong>{bestScheduleMatch.scheduled_shifts.title}</strong>
                  <span>
                    {formatTime(bestScheduleMatch.scheduled_shifts.start_time)} -{" "}
                    {formatTime(bestScheduleMatch.scheduled_shifts.end_time)}
                  </span>
                </div>

                <Badge
                  variant={
                    bestScheduleMatch.isInsideGraceWindow ? "success" : "warning"
                  }
                >
                  {bestScheduleMatch.isInsideGraceWindow
                    ? "Within grace period"
                    : "Outside grace period"}
                </Badge>

                <p className="muted">
                  Grace window: {formatTime(bestScheduleMatch.graceStartAt)} -{" "}
                  {formatTime(bestScheduleMatch.graceEndAt)}
                </p>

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
              onChange={(event) => setSelectedParticipantId(event.target.value)}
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
              label="Happy Score"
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
            <Button onClick={handleClockIn} disabled={submitting || loading}>
              <LogIn size={18} />
              {submitting ? "Processing..." : "Clock In"}
            </Button>

            <Button
              variant="secondary"
              onClick={handleClockOut}
              disabled={submitting || loading}
            >
              <LogOut size={18} />
              {submitting ? "Processing..." : "Clock Out"}
            </Button>
          </div>
        </Card>

        <Card>
          <div className="card-header">
            <div>
              <p className="eyebrow">Live Status</p>
              <h3>Currently Clocked In</h3>
            </div>

            <Badge variant="success">{activeRecords.length}</Badge>
          </div>

          {activeRecords.length === 0 ? (
            <p className="muted">No participants are currently clocked in.</p>
          ) : (
            <div className="active-list">
              {activeRecords.map((record) => (
                <div key={record.id} className="active-item">
                  <div>
                    <strong>
                      {record.participants?.participant_code} ·{" "}
                      {record.participants?.first_name}{" "}
                      {record.participants?.last_name}
                    </strong>

                    <span>
                      Clocked in at {formatTime(record.clock_in_at)} · Happy
                      Score In: {record.happy_score_in}
                    </span>

                    <span>{getRecordLabel(record)}</span>
                  </div>

                  <Badge
                    variant={record.status === "present" ? "success" : "warning"}
                  >
                    {record.status}
                  </Badge>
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