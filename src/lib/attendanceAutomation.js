import { supabase } from "./supabaseClient";

import { fetchCompleteReadOnlyTable } from "./supabaseReadPagination";
import { hasPendingClockTime } from "./afterSchedule";

const ABSENCE_CATCH_UP_DAYS = 30;

function toLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function buildDateTime(dateString, timeString) {
  if (!dateString || !timeString) return null;

  const [year, month, day] = dateString.split("-").map(Number);
  const [hour, minute] = String(timeString).split(":").map(Number);

  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

function buildDateTimeRange(dateString, startTimeString, endTimeString) {
  const startAt = buildDateTime(dateString, startTimeString);
  let endAt = buildDateTime(dateString, endTimeString);

  if (startAt && endAt && endAt <= startAt) {
    endAt = new Date(endAt.getTime() + 24 * 60 * 60 * 1000);
  }

  return {
    startAt,
    endAt,
  };
}

function shouldSkipStatus(status) {
  return [
    "present",
    "late",
    "absent",
    "excused",
    "cancelled",
    "make_up",
    "clocked_in",
    "clocked_out",
  ].includes(status);
}

export async function autoMarkAbsencesForEndedShifts() {
  const now = new Date();
  const catchUpStart = new Date(now);
  catchUpStart.setDate(catchUpStart.getDate() - ABSENCE_CATCH_UP_DAYS);

  const today = toLocalDateString(now);
  const catchUpStartDate = toLocalDateString(catchUpStart);

  const { data: scheduledRows, error: scheduleError } = await supabase
    .from("scheduled_shift_participants")
    .select(
      `
      id,
      participant_id,
      scheduled_shift_id,
      status,
      scheduled_shifts!inner (
        id,
        title,
        shift_date,
        start_time,
        end_time,
        is_cancelled
      )
    `
    )
    .gte("scheduled_shifts.shift_date", catchUpStartDate)
    .lte("scheduled_shifts.shift_date", today)
    .eq("scheduled_shifts.is_cancelled", false);

  if (scheduleError) {
    console.error("Auto absence schedule error:", scheduleError);
    return {
      success: false,
      createdCount: 0,
      error: scheduleError,
    };
  }

  const endedScheduledRows = (scheduledRows || []).filter((row) => {
    const shift = row.scheduled_shifts;

    if (!shift) return false;

    if (shouldSkipStatus(row.status)) return false;

    const range = buildDateTimeRange(
      shift.shift_date,
      shift.start_time,
      shift.end_time
    );

    if (!range.startAt || !range.endAt) return false;

    return now > range.endAt;
  });

  if (endedScheduledRows.length === 0) {
    return {
      success: true,
      createdCount: 0,
      error: null,
    };
  }

  const scheduleIds = endedScheduledRows.map((row) => row.scheduled_shift_id);

  const { data: existingAttendance, error: attendanceError } = await supabase
    .from("attendance_records")
    .select("id, participant_id, scheduled_shift_id")
    .in("scheduled_shift_id", scheduleIds);

  if (attendanceError) {
    console.error("Auto absence attendance error:", attendanceError);
    return {
      success: false,
      createdCount: 0,
      error: attendanceError,
    };
  }

  const existingKeys = new Set(
    (existingAttendance || []).map(
      (record) => `${record.participant_id}:${record.scheduled_shift_id}`
    )
  );

  // A clock out awaiting review has no finalized attendance yet.
  const { data: pending, error: pendingError } = await fetchCompleteReadOnlyTable({
    client: supabase,
    table: "participant_clock_sessions",
    columns: "id,participant_id,clock_in_at,clock_out_at",
    filters: [{ method: "in", column: "status", value: ["open", "needs_review"] }],
    orderBy: [{ column: "id" }],
  });
  if (pendingError) return { success: false, createdCount: 0, error: pendingError };

  const rowsToMarkAbsent = endedScheduledRows.filter((row) => {
    const key = `${row.participant_id}:${row.scheduled_shift_id}`;
    return !existingKeys.has(key) && !hasPendingClockTime(row, pending);
  });

  if (rowsToMarkAbsent.length === 0) {
    return {
      success: true,
      createdCount: 0,
      error: null,
    };
  }

  const attendanceRows = rowsToMarkAbsent.map((row) => {
    const shift = row.scheduled_shifts;

    const range = buildDateTimeRange(
      shift.shift_date,
      shift.start_time,
      shift.end_time
    );

    return {
      participant_id: row.participant_id,
      scheduled_shift_id: row.scheduled_shift_id,
      clock_session_id: null,
      attendance_date: shift.shift_date,
      clock_in_at: null,
      clock_out_at: null,
      happy_score_in: null,
      happy_score_out: null,
      status: "absent",
      clock_status: "not_started",
      scheduled_start_at: range.startAt ? range.startAt.toISOString() : null,
      scheduled_end_at: range.endAt ? range.endAt.toISOString() : null,
      arrival_delta_minutes: null,
      grace_period_minutes: 15,
      manually_adjusted: false,
      adjustment_reason: null,
    };
  });

  const { error: insertError } = await supabase
    .from("attendance_records")
    .insert(attendanceRows);

  if (insertError) {
    console.error("Auto absence insert error:", insertError);
    return {
      success: false,
      createdCount: 0,
      error: insertError,
    };
  }

  const updateResults = await Promise.all(
    rowsToMarkAbsent.map((row) =>
      supabase
        .from("scheduled_shift_participants")
        .update({ status: "absent" })
        .eq("id", row.id)
    )
  );

  const updateError = updateResults.find((result) => result.error)?.error;

  if (updateError) {
    console.error("Auto absence update error:", updateError);
    return {
      success: false,
      createdCount: rowsToMarkAbsent.length,
      error: updateError,
    };
  }

  return {
    success: true,
    createdCount: rowsToMarkAbsent.length,
    error: null,
  };
}
