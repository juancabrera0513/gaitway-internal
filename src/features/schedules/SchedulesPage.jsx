import { useEffect, useEffectEvent, useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Edit,
  Eye,
  Plus,
  RefreshCcw,
  Search,
} from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Select from "../../components/ui/Select";
import Badge from "../../components/ui/Badge";

function SchedulesPage() {
  const [schedules, setSchedules] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [search, setSearch] = useState("");
  const [programFilter, setProgramFilter] = useState("");
  const [weekStart, setWeekStart] = useState(getStartOfWeek(todayDateString()));
  const [loading, setLoading] = useState(true);

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, index) => {
      const date = parseLocalDate(weekStart);
      date.setDate(date.getDate() + index);
      return toLocalDateString(date);
    });
  }, [weekStart]);

  const weekEnd = weekDays[6];

  async function loadData() {
    setLoading(true);

    const [schedulesResult, programsResult] = await Promise.all([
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
          notes,
          is_cancelled,
          programs (
            id,
            name
          ),
          staff_members (
            full_name
          ),
          scheduled_shift_participants (
            id,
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
            ),
            lesson_topics (
              name
            ),
            staff_members (
              full_name
            )
          )
        `
        )
        .gte("shift_date", weekStart)
        .lte("shift_date", weekEnd)
        .order("shift_date", { ascending: true })
        .order("start_time", { ascending: true }),

      supabase
        .from("programs")
        .select("id, name")
        .eq("is_active", true)
        .order("name", { ascending: true }),
    ]);

    if (schedulesResult.error) {
      console.error("Error loading schedules:", schedulesResult.error);
      alert(schedulesResult.error.message);
    } else {
      setSchedules(schedulesResult.data || []);
    }

    if (programsResult.error) {
      console.error("Error loading programs:", programsResult.error);
    } else {
      setPrograms(programsResult.data || []);
    }

    setLoading(false);
  }

  const filteredSchedules = useMemo(() => {
    const value = search.trim().toLowerCase();

    return schedules.filter((schedule) => {
      const participantText =
        schedule.scheduled_shift_participants
          ?.map((row) => {
            const participant = row.participants;
            return `${participant?.participant_code || ""} ${
              participant?.first_name || ""
            } ${participant?.last_name || ""}`;
          })
          .join(" ")
          .toLowerCase() || "";

      const matchesSearch =
        !value ||
        schedule.title?.toLowerCase().includes(value) ||
        schedule.programs?.name?.toLowerCase().includes(value) ||
        schedule.staff_members?.full_name?.toLowerCase().includes(value) ||
        schedule.location?.toLowerCase().includes(value) ||
        participantText.includes(value) ||
        schedule.scheduled_service_blocks?.some((block) =>
          block.service_categories?.name?.toLowerCase().includes(value)
        );

      const matchesProgram =
        !programFilter || schedule.programs?.id === programFilter;

      return matchesSearch && matchesProgram;
    });
  }, [schedules, search, programFilter]);

  const schedulesByDay = useMemo(() => {
    const groups = {};

    weekDays.forEach((day) => {
      groups[day] = [];
    });

    filteredSchedules.forEach((schedule) => {
      if (!groups[schedule.shift_date]) {
        groups[schedule.shift_date] = [];
      }

      groups[schedule.shift_date].push(schedule);
    });

    return groups;
  }, [filteredSchedules, weekDays]);

  const loadScheduleList = useEffectEvent(loadData);

  useEffect(() => {
    document.title = "Schedules | GaitWay Internal";
    const loadTimer = window.setTimeout(loadScheduleList, 0);

    return () => window.clearTimeout(loadTimer);
  }, [weekStart]);

  function goToPreviousWeek() {
    const date = parseLocalDate(weekStart);
    date.setDate(date.getDate() - 7);
    setWeekStart(toLocalDateString(date));
  }

  function goToNextWeek() {
    const date = parseLocalDate(weekStart);
    date.setDate(date.getDate() + 7);
    setWeekStart(toLocalDateString(date));
  }

  function goToThisWeek() {
    setWeekStart(getStartOfWeek(todayDateString()));
  }

  function clearFilters() {
    setSearch("");
    setProgramFilter("");
  }

  function formatDayHeader(value) {
    if (!value) return "-";

    return new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(new Date(`${value}T00:00:00`));
  }

  function formatShortDate(value) {
    if (!value) return "-";

    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
    }).format(new Date(`${value}T00:00:00`));
  }

  function formatTime(value) {
    if (!value) return "-";

    const [hour, minute] = String(value).split(":");
    const date = new Date();
    date.setHours(Number(hour), Number(minute), 0, 0);

    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  function getWeekLabel() {
    return `${formatShortDate(weekStart)} - ${formatShortDate(weekEnd)}`;
  }

  function getParticipantPreview(schedule) {
    const participants = schedule.scheduled_shift_participants || [];

    if (participants.length === 0) return "No participants";

    const preview = participants
      .slice(0, 3)
      .map((row) => {
        const participant = row.participants;
        return `${participant?.participant_code || ""}`.trim();
      })
      .filter(Boolean)
      .join(", ");

    if (participants.length <= 3) return preview;

    return `${preview} +${participants.length - 3} more`;
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Operations</p>
          <h2>Schedules</h2>
          <p className="muted">Week of {getWeekLabel()}</p>
        </div>

        <div className="page-actions">
          <Button variant="secondary" onClick={loadData} disabled={loading}>
            <RefreshCcw size={17} />
            {loading ? "Refreshing..." : "Refresh"}
          </Button>

          <Link to="/schedules/new">
            <Button>
              <Plus size={17} />
              Create Schedule
            </Button>
          </Link>
        </div>
      </div>

      <Card>
        <div className="week-controls">
          <div className="week-controls__buttons">
            <Button variant="secondary" onClick={goToPreviousWeek}>
              <ChevronLeft size={17} />
              Previous Week
            </Button>

            <Button variant="secondary" onClick={goToThisWeek}>
              This Week
            </Button>

            <Button variant="secondary" onClick={goToNextWeek}>
              Next Week
              <ChevronRight size={17} />
            </Button>
          </div>

          <div className="week-controls__range">
            <CalendarDays size={18} />
            <strong>{getWeekLabel()}</strong>
          </div>
        </div>
      </Card>

      <Card>
        <div className="toolbar toolbar--wrap">
          <div className="search-box">
            <Search size={18} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title, program, coach, participant, or category..."
            />
          </div>

          <Select
            id="schedule-program-filter"
            label="Program"
            value={programFilter}
            onChange={(event) => setProgramFilter(event.target.value)}
          >
            <option value="">All programs</option>
            {programs.map((program) => (
              <option key={program.id} value={program.id}>
                {program.name}
              </option>
            ))}
          </Select>

          <Button variant="ghost" onClick={clearFilters}>
            Clear
          </Button>
        </div>
      </Card>

      <Card>
        <div className="card-header">
          <div>
            <h3>Weekly Schedule</h3>
            <p className="muted">
              {loading
                ? "Loading schedules..."
                : `${filteredSchedules.length} schedule(s) found this week.`}
            </p>
          </div>
        </div>

        <div className="schedule-week-list">
          {weekDays.map((day) => {
            const daySchedules = schedulesByDay[day] || [];

            return (
              <section key={day} className="schedule-day-group">
                <div className="schedule-day-group__header">
                  <div>
                    <p className="eyebrow">{formatShortDate(day)}</p>
                    <h3>{formatDayHeader(day)}</h3>
                  </div>

                  <Badge variant={daySchedules.length > 0 ? "success" : "default"}>
                    {daySchedules.length} schedule(s)
                  </Badge>
                </div>

                {daySchedules.length === 0 ? (
                  <div className="schedule-day-empty">
                    <p className="muted">No schedules for this day.</p>
                  </div>
                ) : (
                  <div className="schedule-day-items">
                    {daySchedules.map((schedule) => (
                      <div key={schedule.id} className="schedule-row-card">
                        <div className="schedule-row-card__time">
                          <strong>{formatTime(schedule.start_time)}</strong>
                          <span>{formatTime(schedule.end_time)}</span>
                        </div>

                        <div className="schedule-row-card__content">
                          <div className="schedule-card__title-row">
                            <h3>{schedule.title}</h3>

                            {schedule.is_cancelled && (
                              <Badge variant="danger">Cancelled</Badge>
                            )}
                          </div>

                          <p className="muted">
                            Program:{" "}
                            <strong>{schedule.programs?.name || "-"}</strong>{" "}
                            · Primary Lead:{" "}
                            <strong>
                              {schedule.staff_members?.full_name || "-"}
                            </strong>
                          </p>

                          <div className="schedule-row-meta">
                            <span>
                              {schedule.scheduled_shift_participants?.length || 0}{" "}
                              participants
                            </span>

                            <span>
                              {schedule.scheduled_service_blocks?.length || 0}{" "}
                              service blocks
                            </span>

                            <span>{schedule.location || "No location"}</span>

                            <span>{getParticipantPreview(schedule)}</span>
                          </div>
                        </div>

                        <div className="schedule-row-card__actions">
                          <Link to={`/schedules/${schedule.id}`}>
                            <Button>
                              <Eye size={16} />
                              View
                            </Button>
                          </Link>

                          <Link to={`/schedules/${schedule.id}/edit`}>
                            <Button variant="secondary">
                              <Edit size={16} />
                              Edit
                            </Button>
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

function todayDateString() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getStartOfWeek(dateString) {
  const date = parseLocalDate(dateString);
  const day = date.getDay();

  date.setDate(date.getDate() - day);

  return toLocalDateString(date);
}

function parseLocalDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function toLocalDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export default SchedulesPage;
