export function localDate(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")].join("-");
}

export function scheduleRange(shift) {
  const at = time => new Date(shift.shift_date + "T" + time);
  const startAt = at(shift.start_time);
  const endAt = at(shift.end_time);
  if (endAt <= startAt) endAt.setDate(endAt.getDate() + 1);
  return { startAt, endAt };
}

export function hasPendingClockTime(row, sessions) {
  const { startAt, endAt } = scheduleRange(row.scheduled_shifts);
  return sessions.some(session => session.participant_id === row.participant_id &&
    new Date(session.clock_in_at) < endAt &&
    (!session.clock_out_at || new Date(session.clock_out_at) > startAt));
}

export function reviewReason(start, end, schedules, settings) {
  if (!settings) return "settings_unavailable";
  // A second day's schedule must never hide a missed clock out.
  if (settings.protect_overnight && localDate(start) !== localDate(end)) {
    const midnight = new Date(start);
    midnight.setHours(24, 0, 0, 0);
    const overnight = schedules.some(({ startAt, endAt }) =>
      startAt < midnight && endAt >= midnight && localDate(endAt) === localDate(end)
    );
    if (!overnight) return "overnight";
  }
  const last = schedules.at(-1);
  if (last && end - last.endAt >= settings.review_minutes * 60000) return "overdue";
  return null;
}

export function automaticLimit(session, schedules, index) {
  if (index !== schedules.length - 1 || !session.after_shift_minutes) return null;
  const elapsed = new Date(session.clock_out_at) - schedules[index].endAt;
  return elapsed > 0 && elapsed < session.after_shift_minutes * 60000
    ? session.after_shift_minutes : null;
}

export async function loadAutomationSettings(client) {
  return client.from("attendance_automation_settings")
    .select("auto_assign,review_minutes,protect_overnight,show_alerts")
    .eq("id", 1).single();
}
