import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCcw,
  TimerReset,
} from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { autoMarkAbsencesForEndedShifts } from "../../lib/attendanceAutomation";
import { useSessionAlerts } from "../../lib/useSessionAlerts";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Badge from "../../components/ui/Badge";

const OPEN_SESSIONS_PER_PAGE = 5;

function DashboardPage() {
  const [stats, setStats] = useState({
    scheduledToday: 0,
    clockedIn: 0,
    present: 0,
    late: 0,
    absent: 0,
    makeUp: 0,
  });

  const [todaySchedules, setTodaySchedules] = useState([]);
  const [openSessions, setOpenSessions] = useState([]);
  const { alerts, failed } = useSessionAlerts(openSessions);
  const [openSessionsPage, setOpenSessionsPage] = useState(0);
  const [loading, setLoading] = useState(true);

  const openParticipantIds = useMemo(() => {
    return new Set(
      openSessions
        .filter((session) => session.status === "open")
        .map((session) => session.participant_id)
    );
  }, [openSessions]);

  const openSessionsPageCount = Math.max(
    1,
    Math.ceil(openSessions.length / OPEN_SESSIONS_PER_PAGE)
  );
  const currentOpenSessionsPage = Math.min(
    openSessionsPage,
    openSessionsPageCount - 1
  );
  const paginatedOpenSessions = useMemo(() => {
    const start = currentOpenSessionsPage * OPEN_SESSIONS_PER_PAGE;
    return openSessions.slice(start, start + OPEN_SESSIONS_PER_PAGE);
  }, [currentOpenSessionsPage, openSessions]);

  function todayDateString() {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
  }

  async function initDashboard() {
    setLoading(true);

    await autoMarkAbsencesForEndedShifts();
    await loadDashboardData();

    setLoading(false);
  }

  async function loadDashboardData() {
    const today = todayDateString();

    const [
      scheduledParticipantsResult,
      openSessionsResult,
      attendanceTodayResult,
      schedulesResult,
    ] = await Promise.all([
      supabase
        .from("scheduled_shift_participants")
        .select(
          `
          id,
          status,
          scheduled_shifts!inner (
            id,
            shift_date,
            is_cancelled
          )
        `
        )
        .eq("scheduled_shifts.shift_date", today)
        .eq("scheduled_shifts.is_cancelled", false),

      supabase
        .from("participant_clock_sessions")
        .select(
          `
          id,
          participant_id,
          session_date,
          clock_in_at,
          clock_out_at,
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
        .in("status", ["open", "needs_review"])
        .order("clock_in_at", { ascending: false }),

      supabase
        .from("attendance_records")
        .select("id, status")
        .eq("attendance_date", today),

      supabase
        .from("scheduled_shifts")
        .select(
          `
          id,
          title,
          shift_date,
          start_time,
          end_time,
          location,
          is_cancelled,
          programs (
            name
          ),
          staff_members (
            full_name
          ),
          scheduled_shift_participants (
            id,
            participant_id,
            status,
            participants (
              participant_code,
              first_name,
              last_name
            )
          ),
          scheduled_service_blocks (
            id,
            start_time,
            end_time,
            service_categories (
              name
            )
          )
        `
        )
        .eq("shift_date", today)
        .eq("is_cancelled", false)
        .order("start_time", { ascending: true }),
    ]);

    if (scheduledParticipantsResult.error) {
      console.error(
        "Error loading scheduled participants:",
        scheduledParticipantsResult.error
      );
    }

    if (openSessionsResult.error) {
      console.error("Error loading open sessions:", openSessionsResult.error);
    } else {
      setOpenSessions(openSessionsResult.data || []);
    }

    if (attendanceTodayResult.error) {
      console.error(
        "Error loading today's attendance:",
        attendanceTodayResult.error
      );
    }

    if (schedulesResult.error) {
      console.error("Error loading today's schedules:", schedulesResult.error);
    } else {
      setTodaySchedules(schedulesResult.data || []);
    }

    const scheduledRows = scheduledParticipantsResult.data || [];
    const attendanceRows = attendanceTodayResult.data || [];
    const openRows = openSessionsResult.data || [];

    setStats({
      scheduledToday: scheduledRows.length,
      clockedIn: openRows.filter((session) => session.status === "open").length,
      present: attendanceRows.filter((record) => record.status === "present")
        .length,
      late: attendanceRows.filter((record) => record.status === "late").length,
      absent: attendanceRows.filter((record) => record.status === "absent")
        .length,
      makeUp: attendanceRows.filter((record) => record.status === "make_up")
        .length,
    });
  }

  const loadInitialDashboard = useEffectEvent(initDashboard);

  useEffect(() => {
    document.title = "Dashboard | GaitWay Internal";
    const loadTimer = window.setTimeout(loadInitialDashboard, 0);

    return () => window.clearTimeout(loadTimer);
  }, []);

  async function refreshDashboard() {
    setLoading(true);
    await autoMarkAbsencesForEndedShifts();
    await loadDashboardData();
    setLoading(false);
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
    if (status === "present") return "success";
    if (status === "late") return "warning";
    if (status === "make_up") return "warning";
    if (status === "absent") return "danger";
    if (status === "excused") return "warning";
    if (status === "cancelled") return "danger";
    if (status === "open") return "success";
    if (status === "needs_review") return "warning";
    if (status === "clocked_in") return "success";

    return "default";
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
      open: "Open",
      needs_review: "Needs Review",
    };

    return labels[status] || status;
  }

  function getDisplayedParticipantStatus(row) {
    if (openParticipantIds.has(row.participant_id)) {
      return "clocked_in";
    }

    return row.status;
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Overview</p>
          <h2>Dashboard</h2>
        </div>

        <Button variant="secondary" onClick={refreshDashboard} disabled={loading}>
          <RefreshCcw size={17} />
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      <div className="stats-grid">
        <Card>
          <p className="stat__label">Today’s Scheduled Participants</p>
          <h3 className="stat__value">{stats.scheduledToday}</h3>
        </Card>

        <Card>
          <p className="stat__label">Currently Checked In</p>
          <h3 className="stat__value">{stats.clockedIn}</h3>
        </Card>

        <Card>
          <p className="stat__label">Present Today</p>
          <h3 className="stat__value">{stats.present}</h3>
        </Card>

        <Card>
          <p className="stat__label">Late Today</p>
          <h3 className="stat__value">{stats.late}</h3>
        </Card>

        <Card>
          <p className="stat__label">Absences Today</p>
          <h3 className="stat__value">{stats.absent}</h3>
        </Card>

        <Card>
          <p className="stat__label">Make-Up Shifts Today</p>
          <h3 className="stat__value">{stats.makeUp}</h3>
        </Card>
      </div>

      <div className="dashboard-grid">
        <Card>
          <div className="card-header">
            <div>
              <p className="eyebrow">Live Operations</p>
              <h3>Open Clock Sessions</h3>
            </div>

            <Link to="/open-clock-sessions">
              <Button variant="secondary">
                <TimerReset size={17} />
                Review
              </Button>
            </Link>
          </div>

          {failed && <p role="alert">Overdue alerts unavailable. Refresh to retry.</p>}
          {Object.keys(alerts).length > 0 && (
            <p role="status">Check overdue or overnight sessions ({Object.keys(alerts).length})</p>
          )}
          {openSessions.length === 0 ? (
            <p className="muted">No participants are currently checked in.</p>
          ) : (
            <div className="active-list">
              {paginatedOpenSessions.map((session) => (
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
                      {session.clock_out_at ? "Duration" : "Open for"} {calculateOpenHours(session)} hrs ·{" "}
                      {session.participants?.programs?.name || "No program"}
                    </span>
                  </div>

                  <Badge variant={alerts[session.id] ? "danger" : getStatusVariant(session.status)}>
                    {alerts[session.id] || formatStatusLabel(session.status)}
                  </Badge>
                </div>
              ))}

              {openSessions.length > OPEN_SESSIONS_PER_PAGE && (
                <div className="dashboard-pagination">
                  <span className="muted">
                    {currentOpenSessionsPage * OPEN_SESSIONS_PER_PAGE + 1}-
                    {Math.min(
                      (currentOpenSessionsPage + 1) * OPEN_SESSIONS_PER_PAGE,
                      openSessions.length
                    )}{" "}
                    of {openSessions.length}
                  </span>

                  <div className="dashboard-pagination__controls">
                    <Button
                      variant="secondary"
                      className="dashboard-pagination__button"
                      aria-label="Previous sessions"
                      title="Previous sessions"
                      disabled={currentOpenSessionsPage === 0}
                      onClick={() =>
                        setOpenSessionsPage(
                          Math.max(0, currentOpenSessionsPage - 1)
                        )
                      }
                    >
                      <ChevronLeft size={18} />
                    </Button>

                    <span className="dashboard-pagination__page">
                      {currentOpenSessionsPage + 1} / {openSessionsPageCount}
                    </span>

                    <Button
                      variant="secondary"
                      className="dashboard-pagination__button"
                      aria-label="Next sessions"
                      title="Next sessions"
                      disabled={
                        currentOpenSessionsPage >= openSessionsPageCount - 1
                      }
                      onClick={() =>
                        setOpenSessionsPage(
                          Math.min(
                            openSessionsPageCount - 1,
                            currentOpenSessionsPage + 1
                          )
                        )
                      }
                    >
                      <ChevronRight size={18} />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>

        <Card>
          <div className="card-header">
            <div>
              <p className="eyebrow">Today</p>
              <h3>Today’s Schedules</h3>
            </div>

            <CalendarDays size={22} />
          </div>

          {todaySchedules.length === 0 ? (
            <p className="muted">No schedules found for today.</p>
          ) : (
            <div className="schedule-list">
              {todaySchedules.map((schedule) => (
                <div key={schedule.id} className="schedule-card">
                  <div className="schedule-card__main">
                    <div className="schedule-card__icon">
                      <Clock size={20} />
                    </div>

                    <div>
                      <div className="schedule-card__title-row">
                        <h3>{schedule.title}</h3>
                      </div>

                      <p className="muted">
                        {formatTime(schedule.start_time)} -{" "}
                        {formatTime(schedule.end_time)}
                      </p>

                      <p className="muted">
                        Program:{" "}
                        <strong>{schedule.programs?.name || "-"}</strong> ·
                        Primary Lead:{" "}
                        <strong>
                          {schedule.staff_members?.full_name || "-"}
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="schedule-meta-grid">
                    <div>
                      <span className="meta-label">Participants</span>
                      <strong>
                        {schedule.scheduled_shift_participants?.length || 0}
                      </strong>
                    </div>

                    <div>
                      <span className="meta-label">Service Blocks</span>
                      <strong>
                        {schedule.scheduled_service_blocks?.length || 0}
                      </strong>
                    </div>

                    <div>
                      <span className="meta-label">Location</span>
                      <strong>{schedule.location || "-"}</strong>
                    </div>
                  </div>

                  {schedule.scheduled_shift_participants?.length > 0 && (
                    <div className="dashboard-participant-list">
                      {schedule.scheduled_shift_participants.map((row) => {
                        const displayedStatus = getDisplayedParticipantStatus(row);

                        return (
                          <div
                            key={row.id}
                            className="dashboard-participant-row"
                          >
                            <span>
                              <strong>
                                {row.participants?.participant_code}
                              </strong>{" "}
                              {row.participants?.first_name}{" "}
                              {row.participants?.last_name}
                            </span>

                            <Badge variant={getStatusVariant(displayedStatus)}>
                              {formatStatusLabel(displayedStatus)}
                            </Badge>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {schedule.scheduled_service_blocks?.length > 0 && (
                    <div className="service-block-list">
                      {schedule.scheduled_service_blocks.map((block) => (
                        <div key={block.id} className="service-block-pill">
                          <strong>{block.service_categories?.name}</strong>
                          <span>
                            {formatTime(block.start_time)} -{" "}
                            {formatTime(block.end_time)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export default DashboardPage;
