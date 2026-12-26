import { useEffect, useState } from "react";
import { supabase } from "./supabaseClient";
import { loadAutomationSettings, localDate, reviewReason, scheduleRange } from "./afterSchedule";
import { fetchCompleteReadOnlyTable } from "./supabaseReadPagination";

export const warningLabels = {
  overdue: "Overdue · Check clock out",
  overnight: "Overnight · Check clock out",
  settings_unavailable: "Attendance rules unavailable",
};

async function getAlerts(sessions) {
  const open = sessions.filter(s => s.status === "open");
  if (!open.length) return {};
  const { data: settings, error } = await loadAutomationSettings(supabase);
  if (error) throw error;
  if (!settings.show_alerts) return {};

  const now = new Date();
  const from = new Date(Math.min(...open.map(s => Date.parse(s.clock_in_at))));
  from.setDate(from.getDate() - 1);
  const { data, error: scheduleError } = await fetchCompleteReadOnlyTable({
    client: supabase,
    table: "scheduled_shift_participants",
    columns: "id, participant_id, scheduled_shifts!inner(shift_date,start_time,end_time,is_cancelled)",
    filters: [
      { method: "in", column: "participant_id", value: [...new Set(open.map(s => s.participant_id))] },
      { method: "gte", column: "scheduled_shifts.shift_date", value: localDate(from) },
      { method: "lte", column: "scheduled_shifts.shift_date", value: localDate(now) },
      { column: "scheduled_shifts.is_cancelled", value: false },
    ],
    orderBy: [{ column: "id" }],
  });
  if (scheduleError) throw scheduleError;
  const alerts = {};
  for (const session of open) {
    const start = new Date(session.clock_in_at);
    const covered = data.filter(row => row.participant_id === session.participant_id)
      .map(row => scheduleRange(row.scheduled_shifts))
      .filter(range => start < range.endAt && now > range.startAt)
      .sort((a, b) => a.startAt - b.startAt);
    const reason = reviewReason(start, now, covered, settings);
    if (reason) alerts[session.id] = warningLabels[reason];
  }
  return alerts;
}

export function useSessionAlerts(sessions) {
  const [state, setState] = useState({ alerts: {}, failed: false });
  useEffect(() => {
    let stopped = false;
    let timer;
    async function refresh() {
      try {
        const alerts = await getAlerts(sessions);
        if (!stopped) setState({ alerts, failed: false });
      } catch (error) {
        console.error("Could not check open sessions", error);
        if (!stopped) setState({ alerts: {}, failed: true });
      }
      if (!stopped && sessions.some(s => s.status === "open")) {
        timer = setTimeout(refresh, 60000);
      }
    }
    refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [sessions]);
  return state;
}
