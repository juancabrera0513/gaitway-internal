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
    endAt.setDate(endAt.getDate() + 1);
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

export function buildServiceRowsForAttendance({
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
      if (shift.end_time <= shift.start_time && range.startAt < shiftRange.startAt) {
        range.startAt.setDate(range.startAt.getDate() + 1);
        range.endAt.setDate(range.endAt.getDate() + 1);
      }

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
      auto_after_shift: false,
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

  const last = serviceBlocks.at(-1);
  const extra = clockOutAt - shiftRange.endAt;
  const eligible = attendance.after_shift_minutes && extra > 0 &&
    extra < attendance.after_shift_minutes * 60000 &&
    clockInAt < shiftRange.endAt && last?.service_category_id &&
    last.endAt <= shiftRange.endAt && !attendance.service_hours_overridden;

  if (eligible) {
    // Work only on uncovered gaps. A gap can straddle the shift boundary,
    // or staff may already have assigned part of the overtime.
    for (let i = unassignedRows.length - 1; i >= 0; i--) {
      const gap = unassignedRows[i];
      const start = new Date(gap.start_at);
      const end = new Date(gap.end_at);
      const tail = getOverlapRange(start, end, shiftRange.endAt, clockOutAt);
      if (!tail) continue;
      const hours = calculateHours(tail.startAt, tail.endAt);
      if (!hours) continue;
      const remaining = calculateHours(start, tail.startAt);
      if (remaining) {
        gap.end_at = tail.startAt.toISOString();
        gap.hours = remaining;
      } else {
        unassignedRows.splice(i, 1);
      }
      rows.push({
        attendance_record_id: attendance.id,
        clock_session_id: attendance.clock_session_id,
        auto_after_shift: true,
        service_category_id: last.service_category_id,
        lesson_topic_id: last.lesson_topic_id || null,
        staff_member_id: last.staff_member_id || shift.staff_member_id || null,
        service_date: toLocalDateString(tail.startAt),
        start_at: tail.startAt.toISOString(),
        end_at: tail.endAt.toISOString(),
        hours,
        approval_status: approvalStatus,
        approval_source: approvalSource,
        approved_at: approvalStatus === "approved" ? new Date().toISOString() : null,
        approved_by: approvalStatus === "approved" ? approvedBy : null,
      });
    }
  } else if (extra > 0) {
    const start = new Date(Math.max(clockInAt, shiftRange.endAt));
    const gap = unassignedRows.find(row =>
      row.start_at === start.toISOString() && row.end_at === clockOutAt.toISOString()
    );
    if (gap) gap.reason = "after_shift";
  }

  return {
    serviceRows: rows,
    unassignedRows,
  };
}
