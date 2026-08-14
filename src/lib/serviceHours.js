import { supabase } from "./supabaseClient";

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

function getOverlapRange(startA, endA, startB, endB) {
  const startAt = new Date(Math.max(startA.getTime(), startB.getTime()));
  const endAt = new Date(Math.min(endA.getTime(), endB.getTime()));

  if (endAt <= startAt) {
    return null;
  }

  return {
    startAt,
    endAt,
  };
}

function roundHours(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function calculateHours(startAt, endAt) {
  if (!startAt || !endAt) return 0;

  const diffMs = endAt.getTime() - startAt.getTime();

  if (diffMs <= 0) return 0;

  return roundHours(diffMs / 1000 / 60 / 60);
}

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

function computeOverlapSegments(rangeStart, rangeEnd, intervals) {
  const segments = [];

  (intervals || []).forEach((interval) => {
    const overlap = getOverlapRange(
      rangeStart,
      rangeEnd,
      interval.startAt,
      interval.endAt
    );

    if (overlap) segments.push(overlap);
  });

  return segments;
}

// Walks the covered segments (scheduled service blocks + already-assigned
// unassigned-hours intervals) and pushes an "unassigned" row for every gap
// still left uncovered between rangeStart and rangeEnd. Segments that are
// already assigned are treated exactly like scheduled coverage so we never
// regenerate a duplicate pending row for hours staff already reviewed.
function pushUnassignedGapRows({
  unassignedRows,
  attendance,
  rangeStart,
  rangeEnd,
  coveredSegments,
  scheduledShiftId,
}) {
  const sortedSegments = [...coveredSegments].sort(
    (a, b) => a.startAt.getTime() - b.startAt.getTime()
  );

  let cursor = rangeStart;

  sortedSegments.forEach((segment) => {
    if (segment.startAt > cursor) {
      const hours = calculateHours(cursor, segment.startAt);

      if (hours > 0) {
        unassignedRows.push({
          attendance_record_id: attendance.id,
          participant_id: attendance.participant_id,
          scheduled_shift_id: scheduledShiftId,
          clock_session_id: attendance.clock_session_id || null,
          service_date: toLocalDateString(cursor),
          start_at: cursor.toISOString(),
          end_at: segment.startAt.toISOString(),
          hours,
          reason: "outside_service_blocks",
          status: "pending",
        });
      }
    }

    if (segment.endAt > cursor) {
      cursor = segment.endAt;
    }
  });

  if (cursor < rangeEnd) {
    const hours = calculateHours(cursor, rangeEnd);

    if (hours > 0) {
      unassignedRows.push({
        attendance_record_id: attendance.id,
        participant_id: attendance.participant_id,
        scheduled_shift_id: scheduledShiftId,
        clock_session_id: attendance.clock_session_id || null,
        service_date: toLocalDateString(cursor),
        start_at: cursor.toISOString(),
        end_at: rangeEnd.toISOString(),
        hours,
        reason: "outside_service_blocks",
        status: "pending",
      });
    }
  }
}

function buildServiceRowsForAttendance({
  attendance,
  approvedBy,
  approvalStatus = "approved",
  approvalSource = "system_scheduled_block",
  assignedIntervals = [],
}) {
  const rows = [];
  const unassignedRows = [];

  if (!attendance.clock_in_at || !attendance.clock_out_at) {
    return {
      serviceRows: rows,
      unassignedRows,
    };
  }

  const shift = attendance.scheduled_shifts;

  if (!shift) {
    const clockInAt = new Date(attendance.clock_in_at);
    const clockOutAt = new Date(attendance.clock_out_at);

    if (clockOutAt > clockInAt) {
      const assignedCoverage = computeOverlapSegments(
        clockInAt,
        clockOutAt,
        assignedIntervals
      );

      pushUnassignedGapRows({
        unassignedRows,
        attendance,
        rangeStart: clockInAt,
        rangeEnd: clockOutAt,
        coveredSegments: assignedCoverage,
        scheduledShiftId: null,
      });
    }

    return {
      serviceRows: rows,
      unassignedRows,
    };
  }

  const clockInAt = new Date(attendance.clock_in_at);
  const clockOutAt = new Date(attendance.clock_out_at);

  if (Number.isNaN(clockInAt.getTime()) || Number.isNaN(clockOutAt.getTime())) {
    return {
      serviceRows: rows,
      unassignedRows,
    };
  }

  if (clockOutAt <= clockInAt) {
    return {
      serviceRows: rows,
      unassignedRows,
    };
  }

  const shiftRange = buildDateTimeRange(
    shift.shift_date,
    shift.start_time,
    shift.end_time
  );

  const serviceBlocks = [...(shift.scheduled_service_blocks || [])]
    .map((block) => {
      const range = buildDateTimeRange(
        shift.shift_date,
        block.start_time,
        block.end_time
      );

      if (!range.startAt || !range.endAt) return null;

      return {
        ...block,
        startAt: range.startAt,
        endAt: range.endAt,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());

  const coveredSegments = [];

  serviceBlocks.forEach((block) => {
    const overlap = getOverlapRange(
      clockInAt,
      clockOutAt,
      block.startAt,
      block.endAt
    );

    if (!overlap) return;

    const hours = calculateHours(overlap.startAt, overlap.endAt);

    if (hours <= 0) return;

    coveredSegments.push({
      startAt: overlap.startAt,
      endAt: overlap.endAt,
    });

    rows.push({
      attendance_record_id: attendance.id,
      scheduled_service_block_id: block.id,
      service_category_id: block.service_category_id,
      lesson_topic_id: block.lesson_topic_id || null,
      staff_member_id: block.staff_member_id || shift.staff_member_id || null,
      service_date: toLocalDateString(overlap.startAt),
      start_at: overlap.startAt.toISOString(),
      end_at: overlap.endAt.toISOString(),
      hours,
      notes: block.notes || null,
      clock_session_id: attendance.clock_session_id || null,
      approval_status: approvalStatus,
      approval_source: approvalSource,
      approved_at:
        approvalStatus === "approved" ? new Date().toISOString() : null,
      approved_by: approvalStatus === "approved" ? approvedBy : null,
    });
  });

  const assignedCoverage = computeOverlapSegments(
    clockInAt,
    clockOutAt,
    assignedIntervals
  );

  pushUnassignedGapRows({
    unassignedRows,
    attendance,
    rangeStart: clockInAt,
    rangeEnd: clockOutAt,
    coveredSegments: [...coveredSegments, ...assignedCoverage],
    scheduledShiftId: attendance.scheduled_shift_id,
  });

  if (shiftRange.startAt && clockInAt < shiftRange.startAt) {
    const beforeShiftOverlap = getOverlapRange(
      clockInAt,
      clockOutAt,
      clockInAt,
      shiftRange.startAt
    );

    if (beforeShiftOverlap) {
      const existingIndex = unassignedRows.findIndex(
        (row) =>
          row.start_at === beforeShiftOverlap.startAt.toISOString() &&
          row.end_at === beforeShiftOverlap.endAt.toISOString()
      );

      if (existingIndex >= 0) {
        unassignedRows[existingIndex].reason = "before_shift";
      }
    }
  }

  if (shiftRange.endAt && clockOutAt > shiftRange.endAt) {
    const afterShiftOverlap = getOverlapRange(
      clockInAt,
      clockOutAt,
      shiftRange.endAt,
      clockOutAt
    );

    if (afterShiftOverlap) {
      const existingIndex = unassignedRows.findIndex(
        (row) =>
          row.start_at === afterShiftOverlap.startAt.toISOString() &&
          row.end_at === afterShiftOverlap.endAt.toISOString()
      );

      if (existingIndex >= 0) {
        unassignedRows[existingIndex].reason = "after_shift";
      }
    }
  }

  return {
    serviceRows: rows,
    unassignedRows,
  };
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
