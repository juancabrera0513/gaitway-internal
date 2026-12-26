import { supabase } from "./supabaseClient";

import { buildServiceRowsForAttendance } from "./serviceCalculation.js";

async function getCurrentUserId() {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return user?.id || null;
}

async function loadAttendanceRecord(attendanceRecordId) {
  const { data, error } = await supabase
    .from("attendance_records")
    .select(
      `
      id,
      participant_id,
      scheduled_shift_id,
      clock_session_id,
      attendance_date,
      clock_in_at,
      clock_out_at,
      status,
      manually_adjusted,
      service_hours_overridden,
      after_shift_minutes,
      updated_at,
      scheduled_shifts (
        id,
        shift_date,
        start_time,
        end_time,
        staff_member_id,
        scheduled_service_blocks (
          id,
          start_time,
          end_time,
          service_category_id,
          lesson_topic_id,
          staff_member_id,
          notes
        )
      )
    `
    )
    .eq("id", attendanceRecordId)
    .single();

  return {
    data,
    error,
  };
}

async function clearCalculatedServiceHours(attendanceRecordId) {
  const { error } = await supabase
    .from("attendance_service_hours")
    .delete()
    .eq("attendance_record_id", attendanceRecordId)
    .not("scheduled_service_block_id", "is", null);

  return {
    success: !error,
    error,
  };
}

async function clearCalculatedUnassignedHours(attendanceRecordId) {
  const { error } = await supabase
    .from("unassigned_service_hours")
    .delete()
    .eq("attendance_record_id", attendanceRecordId)
    .neq("status", "assigned");

  return {
    success: !error,
    error,
  };
}

async function insertServiceHourRows(rows) {
  if (!rows.length) {
    return {
      success: true,
      error: null,
    };
  }

  const { error } = await supabase.from("attendance_service_hours").insert(rows);

  return {
    success: !error,
    error,
  };
}

async function insertUnassignedRows(rows) {
  if (!rows.length) {
    return {
      success: true,
      error: null,
    };
  }

  const { error } = await supabase.from("unassigned_service_hours").insert(rows);

  return {
    success: !error,
    error,
  };
}

async function loadAssignedUnassignedIntervals(attendanceRecordId) {
  const { data, error } = await supabase
    .from("unassigned_service_hours")
    .select("start_at, end_at")
    .eq("attendance_record_id", attendanceRecordId)
    .eq("status", "assigned");

  if (error) {
    return {
      intervals: [],
      error,
    };
  }

  const intervals = (data || [])
    .map((row) => ({
      startAt: new Date(row.start_at),
      endAt: new Date(row.end_at),
    }))
    .filter(
      (interval) =>
        !Number.isNaN(interval.startAt.getTime()) &&
        !Number.isNaN(interval.endAt.getTime()) &&
        interval.endAt > interval.startAt
    );

  return {
    intervals,
    error: null,
  };
}

async function loadCalculatedRows(attendanceRecordId) {
  const [serviceResult, unassignedResult] = await Promise.all([
    supabase
      .from("attendance_service_hours")
      .select("*")
      .eq("attendance_record_id", attendanceRecordId)
      .not("scheduled_service_block_id", "is", null),
    supabase
      .from("unassigned_service_hours")
      .select("*")
      .eq("attendance_record_id", attendanceRecordId)
      .neq("status", "assigned"),
  ]);

  return {
    serviceRows: serviceResult.data || [],
    unassignedRows: unassignedResult.data || [],
    error: serviceResult.error || unassignedResult.error || null,
  };
}

async function restoreCalculatedRows({
  attendanceRecordId,
  serviceRows,
  unassignedRows,
}) {
  await clearCalculatedServiceHours(attendanceRecordId);
  await clearCalculatedUnassignedHours(attendanceRecordId);

  const serviceResult = await insertServiceHourRows(serviceRows);

  if (!serviceResult.success) return serviceResult;

  return insertUnassignedRows(unassignedRows);
}

export async function recalculateAttendanceServiceHours(attendanceRecordId) {
  if (!attendanceRecordId) {
    return {
      success: false,
      error: new Error("Missing attendance record id."),
    };
  }

  const { data: attendance, error: loadError } = await loadAttendanceRecord(
    attendanceRecordId
  );

  if (loadError) {
    return {
      success: false,
      error: loadError,
    };
  }

  if (attendance.service_hours_overridden) {
    return {
      success: true,
      error: null,
      preservedManualAllocation: true,
    };
  }

  const approvedBy = await getCurrentUserId();

  const { intervals: assignedIntervals, error: assignedIntervalsError } =
    await loadAssignedUnassignedIntervals(attendanceRecordId);

  if (assignedIntervalsError) {
    return {
      success: false,
      error: assignedIntervalsError,
    };
  }

  const { serviceRows, unassignedRows } = buildServiceRowsForAttendance({
    attendance,
    approvedBy,
    approvalStatus: "approved",
    approvalSource: attendance.manually_adjusted
      ? "staff_manual_correction"
      : "system_scheduled_block",
    assignedIntervals,
  });

  if (attendance.after_shift_minutes) {
    const { error } = await supabase.rpc("replace_after_shift_hours", {
      p_record: attendance.id,
      p_version: attendance.updated_at,
      p_services: serviceRows,
      p_gaps: unassignedRows,
    });
    return { success: !error, error };
  }

  const previousRows = await loadCalculatedRows(attendanceRecordId);

  if (previousRows.error) {
    return {
      success: false,
      error: previousRows.error,
    };
  }

  const clearServiceResult = await clearCalculatedServiceHours(attendanceRecordId);

  if (!clearServiceResult.success) {
    return clearServiceResult;
  }

  const clearUnassignedResult =
    await clearCalculatedUnassignedHours(attendanceRecordId);

  if (!clearUnassignedResult.success) {
    await restoreCalculatedRows({
      attendanceRecordId,
      serviceRows: previousRows.serviceRows,
      unassignedRows: previousRows.unassignedRows,
    });
    return clearUnassignedResult;
  }

  const serviceInsertResult = await insertServiceHourRows(serviceRows);

  if (!serviceInsertResult.success) {
    await restoreCalculatedRows({
      attendanceRecordId,
      serviceRows: previousRows.serviceRows,
      unassignedRows: previousRows.unassignedRows,
    });
    return serviceInsertResult;
  }

  const unassignedInsertResult = await insertUnassignedRows(unassignedRows);

  if (!unassignedInsertResult.success) {
    await restoreCalculatedRows({
      attendanceRecordId,
      serviceRows: previousRows.serviceRows,
      unassignedRows: previousRows.unassignedRows,
    });
    return unassignedInsertResult;
  }

  return {
    success: true,
    error: null,
  };
}

export async function recalculateServiceHoursForSchedule(scheduledShiftId) {
  if (!scheduledShiftId) {
    return {
      success: false,
      error: new Error("Missing scheduled shift id."),
    };
  }

  const { data: attendanceRecords, error } = await supabase
    .from("attendance_records")
    .select("id")
    .eq("scheduled_shift_id", scheduledShiftId);

  if (error) {
    return {
      success: false,
      error,
    };
  }

  for (const record of attendanceRecords || []) {
    const result = await recalculateAttendanceServiceHours(record.id);

    if (!result.success) {
      return result;
    }
  }

  return {
    success: true,
    error: null,
  };
}
