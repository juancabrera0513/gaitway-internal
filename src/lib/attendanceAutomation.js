import { supabase } from "./supabaseClient";

function todayDateString() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function buildDateTime(dateString, timeString) {
  if (!dateString || !timeString) return null;

  const [year, month, day] = dateString.split("-").map(Number);
  const [hour, minute] = timeString.split(":").map(Number);

  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

export async function autoMarkAbsencesForEndedShifts() {
  const today = todayDateString();
  const now = new Date();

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
    .eq("scheduled_shifts.shift_date", today)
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

    const shiftEndAt = buildDateTime(shift.shift_date, shift.end_time);

    if (!shiftEndAt) return false;

    if (now <= shiftEndAt) return false;

    if (row.status === "present") return false;
    if (row.status === "late") return false;
    if (row.status === "absent") return false;
    if (row.status === "excused") return false;
    if (row.status === "cancelled") return false;

    return true;
  });

  if (endedScheduledRows.length === 0) {
    return {
      success: true,
      createdCount: 0,
      error: null,
    };
  }

  const { data: existingAttendance, error: attendanceError } = await supabase
    .from("attendance_records")
    .select("id, participant_id, scheduled_shift_id")
    .eq("attendance_date", today)
    .not("scheduled_shift_id", "is", null);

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

  const rowsToMarkAbsent = endedScheduledRows.filter((row) => {
    const key = `${row.participant_id}:${row.scheduled_shift_id}`;
    return !existingKeys.has(key);
  });

  if (rowsToMarkAbsent.length === 0) {
    return {
      success: true,
      createdCount: 0,
      error: null,
    };
  }

  const attendanceRows = rowsToMarkAbsent.map((row) => ({
    participant_id: row.participant_id,
    scheduled_shift_id: row.scheduled_shift_id,
    attendance_date: today,
    status: "absent",
    clock_status: "not_started",
    manually_adjusted: false,
    adjustment_reason: null,
  }));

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