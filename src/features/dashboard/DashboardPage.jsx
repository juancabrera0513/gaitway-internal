import { useEffect, useState } from "react";
import { CalendarDays, Clock, RefreshCcw, UserCheck, UserX } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { autoMarkAbsencesForEndedShifts } from "../../lib/attendanceAutomation";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Badge from "../../components/ui/Badge";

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
  const [activeRecords, setActiveRecords] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    document.title = "Dashboard | GaitWay Internal";
    initDashboard();
  }, []);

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
      activeRecordsResult,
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
        .from("attendance_records")
        .select(
          `
          id,
          participant_id,
          scheduled_shift_id,
          clock_in_at,
          happy_score_in,
          status,
          participants (
            participant_code,
            first_name,
            last_name
          ),
          scheduled_shifts (
            title
          )
        `
        )
        .eq("clock_status", "clocked_in")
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

    if (activeRecordsResult.error) {
      console.error("Error loading active records:", activeRecordsResult.error);
    } else {
      setActiveRecords(activeRecordsResult.data || []);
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
    const activeRows = activeRecordsResult.data || [];

    setStats({
      scheduledToday: scheduledRows.length,
      clockedIn: activeRows.length,
      present: attendanceRows.filter((record) => record.status === "present")
        .length,
      late: attendanceRows.filter((record) => record.status === "late").length,
      absent: attendanceRows.filter((record) => record.status === "absent")
        .length,
      makeUp: attendanceRows.filter((record) => record.status === "make_up")
        .length,
    });
  }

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

    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(value));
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
          <p className="stat__label">Currently Clocked In</p>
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
                      Score In: {record.happy_score_in ?? "-"}
                    </span>

                    <span>
                      {record.scheduled_shifts?.title ||
                        "Unscheduled / Make-Up Shift"}
                    </span>
                  </div>

                  <Badge variant={getStatusVariant(record.status)}>
                    {formatStatusLabel(record.status)}
                  </Badge>
                </div>
              ))}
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
                      {schedule.scheduled_shift_participants.map((row) => (
                        <div key={row.id} className="dashboard-participant-row">
                          <span>
                            <strong>
                              {row.participants?.participant_code}
                            </strong>{" "}
                            {row.participants?.first_name}{" "}
                            {row.participants?.last_name}
                          </span>

                          <Badge variant={getStatusVariant(row.status)}>
                            {formatStatusLabel(row.status)}
                          </Badge>
                        </div>
                      ))}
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