import {
  getDisplayedMinutesBetween,
  hasSameExactTimestamp,
  resolveEditedDateTime,
  toDatetimeLocal,
} from "./minutePrecisionDateTime.js";

export { resolveEditedDateTime, toDatetimeLocal };

export const emptyServiceAllocation = {
  service_category_id: "",
  lesson_topic_id: "",
  staff_member_id: "",
  start_at: "",
  minutes: "",
  notes: "",
};

function isSameDisplayedMinute(firstValue, secondValue) {
  if (!firstValue || !secondValue) return false;

  return toDatetimeLocal(firstValue) === toDatetimeLocal(secondValue);
}

export function getMinutesBetween(startValue, endValue) {
  return getDisplayedMinutesBetween(startValue, endValue);
}

function getAllocationRange(allocation) {
  const startAt = new Date(allocation?.start_at || "");
  const minutes = Number(allocation?.minutes);

  if (
    Number.isNaN(startAt.getTime()) ||
    !Number.isInteger(minutes) ||
    minutes <= 0
  ) {
    return null;
  }

  return {
    startAt,
    endAt: new Date(startAt.getTime() + minutes * 60000),
    minutes,
  };
}

export function buildServiceAllocations(serviceRows = []) {
  return [...serviceRows]
    .filter((row) => Number(row.hours || 0) > 0)
    .sort((a, b) => {
      const startComparison = String(a.start_at || "").localeCompare(
        String(b.start_at || "")
      );

      if (startComparison !== 0) return startComparison;
      return String(a.id || "").localeCompare(String(b.id || ""));
    })
    .map((row) => {
      const intervalMinutes = getMinutesBetween(row.start_at, row.end_at);
      const displayedMinutes =
        intervalMinutes || Math.round(Number(row.hours || 0) * 60);

      return {
        original_id: row.id || null,
        service_category_id:
          row.service_category_id || row.service_categories?.id || "",
        lesson_topic_id: row.lesson_topic_id || row.lesson_topics?.id || "",
        staff_member_id: row.staff_member_id || row.staff_members?.id || "",
        start_at: toDatetimeLocal(row.start_at),
        original_start_at: row.start_at || null,
        original_end_at: row.end_at || null,
        original_minutes: String(displayedMinutes),
        minutes: String(displayedMinutes),
        notes: row.notes || "",
      };
    });
}

export function isAttendanceServiceMetadataOnlyEdit({
  clockInAt,
  clockOutAt,
  originalClockInAt,
  originalClockOutAt,
  originalAllocationCount,
  allocations,
}) {
  const resolvedClockInAt = resolveEditedDateTime(
    clockInAt,
    originalClockInAt
  );
  const resolvedClockOutAt = resolveEditedDateTime(
    clockOutAt,
    originalClockOutAt
  );

  if (
    !hasSameExactTimestamp(resolvedClockInAt, originalClockInAt) ||
    !hasSameExactTimestamp(resolvedClockOutAt, originalClockOutAt) ||
    (allocations || []).length !== originalAllocationCount
  ) {
    return false;
  }

  return (allocations || []).every((allocation) => {
    const originalMinutes = Number(allocation.original_minutes);

    return (
      Boolean(allocation.original_id) &&
      allocation.start_at === toDatetimeLocal(allocation.original_start_at) &&
      Number.isFinite(originalMinutes) &&
      Number(allocation.minutes) === originalMinutes
    );
  });
}

export function validateAttendanceServiceMetadataEdit({
  allocations,
  reason,
}) {
  const errors = [];

  (allocations || []).forEach((allocation, index) => {
    if (!allocation.original_id) {
      errors.push(`Service ${index + 1} is missing its original record.`);
    }

    if (!allocation.service_category_id) {
      errors.push(`Service ${index + 1} requires a category.`);
    }
  });

  if (!reason?.trim()) {
    errors.push("A review or correction reason is required.");
  }

  return {
    errors: [...new Set(errors)],
    isValid: errors.length === 0,
  };
}

export function getServiceEditorSummary({
  clockInAt,
  clockOutAt,
  allocations,
}) {
  const availableMinutes = getMinutesBetween(clockInAt, clockOutAt);
  const assignedMinutes = (allocations || []).reduce((total, allocation) => {
    const minutes = Number(allocation.minutes);
    return total + (Number.isFinite(minutes) && minutes > 0 ? minutes : 0);
  }, 0);

  return {
    availableMinutes,
    assignedMinutes,
    remainingMinutes: availableMinutes - assignedMinutes,
  };
}

export function createServiceAllocationForFirstGap({
  clockInAt,
  clockOutAt,
  allocations,
}) {
  const clockIn = new Date(clockInAt || "");
  const clockOut = new Date(clockOutAt || "");

  if (
    Number.isNaN(clockIn.getTime()) ||
    Number.isNaN(clockOut.getTime()) ||
    clockOut <= clockIn
  ) {
    return { ...emptyServiceAllocation };
  }

  const ranges = (allocations || [])
    .map(getAllocationRange)
    .filter(Boolean)
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());

  let cursor = clockIn;

  for (const range of ranges) {
    if (range.endAt <= cursor) continue;

    if (range.startAt > cursor) {
      const gapEnd = range.startAt < clockOut ? range.startAt : clockOut;
      const minutes = getMinutesBetween(cursor, gapEnd);

      if (minutes > 0) {
        return {
          ...emptyServiceAllocation,
          start_at: toDatetimeLocal(cursor),
          minutes: String(minutes),
        };
      }
    }

    if (range.endAt > cursor) cursor = range.endAt;
    if (cursor >= clockOut) break;
  }

  const minutes = getMinutesBetween(cursor, clockOut);

  if (minutes <= 0) return { ...emptyServiceAllocation };

  return {
    ...emptyServiceAllocation,
    start_at: toDatetimeLocal(cursor),
    minutes: String(minutes),
  };
}

export function validateAttendanceServiceEdit({
  clockInAt,
  clockOutAt,
  allocations,
  reason,
}) {
  const errors = [];
  const summary = getServiceEditorSummary({
    clockInAt,
    clockOutAt,
    allocations,
  });
  const clockIn = new Date(clockInAt || "");
  const clockOut = new Date(clockOutAt || "");
  const clockRangeIsValid =
    !Number.isNaN(clockIn.getTime()) &&
    !Number.isNaN(clockOut.getTime()) &&
    clockOut > clockIn;
  const validRanges = [];

  if (!clockRangeIsValid) {
    errors.push("Clock out must be after clock in.");
  }

  (allocations || []).forEach((allocation, index) => {
    const minutes = Number(allocation.minutes);
    const range = getAllocationRange(allocation);

    if (!allocation.service_category_id) {
      errors.push(`Service ${index + 1} requires a category.`);
    }

    if (!allocation.start_at || !range) {
      if (!allocation.start_at) {
        errors.push(`Service ${index + 1} requires a start time.`);
      }

      if (!Number.isInteger(minutes) || minutes <= 0) {
        errors.push(`Service ${index + 1} requires a whole number of minutes.`);
      }

      return;
    }

    if (
      clockRangeIsValid &&
      (range.startAt < clockIn || range.endAt > clockOut)
    ) {
      errors.push(`Service ${index + 1} must stay within the attendance time.`);
    }

    validRanges.push({ ...range, index });
  });

  validRanges
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    .forEach((range, index, sortedRanges) => {
      const previousRange = sortedRanges[index - 1];

      if (previousRange && range.startAt < previousRange.endAt) {
        errors.push(
          `Service ${range.index + 1} overlaps another service allocation.`
        );
      }
    });

  if (summary.remainingMinutes < 0) {
    errors.push(
      `Assigned services exceed the available time by ${Math.abs(
        summary.remainingMinutes
      )} minute(s).`
    );
  }

  if (!reason?.trim()) {
    errors.push("A review or correction reason is required.");
  }

  return {
    errors: [...new Set(errors)],
    summary,
    isValid: errors.length === 0,
  };
}

export function buildServiceEditorRpcAllocations(
  allocations = [],
  {
    clockInAt = null,
    clockOutAt = null,
    fillExactRange = false,
  } = {}
) {
  const exactClockIn = new Date(clockInAt || "");
  const exactClockOut = new Date(clockOutAt || "");
  const hasExactClockIn = !Number.isNaN(exactClockIn.getTime());
  const hasExactClockOut = !Number.isNaN(exactClockOut.getTime());
  let previousEndAt = null;

  const normalizedAllocations = allocations
    .map((allocation) => {
      const displayedOriginalStart = toDatetimeLocal(
        allocation.original_start_at
      );
      const originalMinutes = Number.isFinite(
        Number(allocation.original_minutes)
      )
        ? Number(allocation.original_minutes)
        : getMinutesBetween(
            allocation.original_start_at,
            allocation.original_end_at
          );
      const preserveOriginalStart =
        allocation.original_start_at &&
        allocation.start_at === displayedOriginalStart;
      const startAt = preserveOriginalStart
        ? new Date(allocation.original_start_at)
        : new Date(allocation.start_at);
      const preserveOriginalEnd =
        allocation.original_end_at &&
        allocation.start_at === displayedOriginalStart &&
        Number(allocation.minutes) === originalMinutes;

      return {
        allocation,
        preserveOriginalStart,
        preserveOriginalEnd,
        startAt,
      };
    })
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    .map(({ allocation, preserveOriginalStart, preserveOriginalEnd, startAt }) => {
      let normalizedStartAt = startAt;

      // datetime-local fields display only through the minute. When a visible
      // boundary matches an exact punch boundary, retain the hidden seconds so
      // the RPC never receives a service just outside the attendance window.
      if (
        hasExactClockIn &&
        !preserveOriginalStart &&
        isSameDisplayedMinute(normalizedStartAt, exactClockIn)
      ) {
        normalizedStartAt = exactClockIn;
      } else if (
        !preserveOriginalStart &&
        previousEndAt &&
        isSameDisplayedMinute(normalizedStartAt, previousEndAt)
      ) {
        normalizedStartAt = previousEndAt;
      }

      let normalizedEndAt = preserveOriginalEnd
        ? new Date(allocation.original_end_at)
        : new Date(
            normalizedStartAt.getTime() + Number(allocation.minutes) * 60000
          );

      if (
        hasExactClockOut &&
        !preserveOriginalEnd &&
        isSameDisplayedMinute(normalizedEndAt, exactClockOut)
      ) {
        normalizedEndAt = exactClockOut;
      }

      previousEndAt = normalizedEndAt;

      return {
        service_category_id: allocation.service_category_id,
        lesson_topic_id: allocation.lesson_topic_id || null,
        staff_member_id: allocation.staff_member_id || null,
        start_at: normalizedStartAt.toISOString(),
        end_at: normalizedEndAt.toISOString(),
        notes: allocation.notes?.trim() || null,
      };
    });

  if (
    fillExactRange &&
    hasExactClockOut &&
    normalizedAllocations.length > 0
  ) {
    const lastAllocation = normalizedAllocations.at(-1);

    if (exactClockOut > new Date(lastAllocation.start_at)) {
      lastAllocation.end_at = exactClockOut.toISOString();
    }
  }

  return normalizedAllocations;
}

export async function saveAttendanceServiceMetadataEdit({
  client,
  attendanceRecordId,
  expectedUpdatedAt,
  allocations,
  reason,
}) {
  const { data, error } = await client.rpc(
    "update_attendance_service_metadata_atomic",
    {
      p_attendance_record_id: attendanceRecordId,
      p_expected_updated_at: expectedUpdatedAt,
      p_allocations: allocations.map((allocation) => ({
        id: allocation.original_id,
        service_category_id: allocation.service_category_id,
        lesson_topic_id: allocation.lesson_topic_id || null,
        staff_member_id: allocation.staff_member_id || null,
        notes: allocation.notes?.trim() || null,
      })),
      p_reason: reason.trim(),
    }
  );

  return {
    success: !error && data === attendanceRecordId,
    error,
    attendanceRecordId: data || null,
  };
}

export async function saveAttendanceServiceEdit({
  client,
  attendanceRecordId,
  expectedUpdatedAt,
  clockInAt,
  clockOutAt,
  allocations,
  reason,
}) {
  const { data, error } = await client.rpc(
    "update_attendance_and_service_hours_atomic",
    {
      p_attendance_record_id: attendanceRecordId,
      p_expected_updated_at: expectedUpdatedAt,
      p_clock_in_at: clockInAt,
      p_clock_out_at: clockOutAt,
      p_allocations: buildServiceEditorRpcAllocations(allocations, {
        clockInAt,
        clockOutAt,
      }),
      p_reason: reason.trim(),
    }
  );

  return {
    success: !error && data === attendanceRecordId,
    error,
    attendanceRecordId: data || null,
  };
}
