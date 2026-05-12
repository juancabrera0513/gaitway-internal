import { supabase } from "./supabaseClient";

function buildDateTime(dateString, timeString) {
  if (!dateString || !timeString) return null;

  const [year, month, day] = dateString.split("-").map(Number);
  const [hour, minute] = timeString.split(":").map(Number);

  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

function calculateOverlap(clockInAt, clockOutAt, blockStartAt, blockEndAt) {
  const overlapStart = new Date(
    Math.max(clockInAt.getTime(), blockStartAt.getTime())
  );

  const overlapEnd = new Date(
    Math.min(clockOutAt.getTime(), blockEndAt.getTime())
  );

  const diffMs = overlapEnd.getTime() - overlapStart.getTime();

  if (diffMs <= 0) {
    return null;
  }

  return {
    startAt: overlapStart,
    endAt: overlapEnd,
    hours: Math.round((diffMs / 1000 / 60 / 60) * 100) / 100,
  };
}

export async function recalculateAttendanceServiceHours(attendanceRecordId) {
  if (!attendanceRecordId) {
    return {
      success: false,
      insertedCount: 0,
      error: new Error("Missing attendance record id."),
    };
  }

  const { data: record, error: recordError } = await supabase
    .from("attendance_records")
    .select(
      `
      id,
      scheduled_shift_id,
      attendance_date,
      clock_in_at,
      clock_out_at,
      status,
      scheduled_shifts (
        id,
        shift_date
      )
    `
    )
    .eq("id", attendanceRecordId)
    .single();

  if (recordError) {
    console.error("Error loading attendance record:", {
      message: recordError.message,
      details: recordError.details,
      hint: recordError.hint,
      code: recordError.code,
    });

    return {
      success: false,
      insertedCount: 0,
      error: recordError,
    };
  }

  const { error: deleteError } = await supabase
    .from("attendance_service_hours")
    .delete()
    .eq("attendance_record_id", attendanceRecordId);

  if (deleteError) {
    console.error("Error clearing service hours:", {
      message: deleteError.message,
      details: deleteError.details,
      hint: deleteError.hint,
      code: deleteError.code,
    });

    return {
      success: false,
      insertedCount: 0,
      error: deleteError,
    };
  }

  const shouldSkip =
    !record.scheduled_shift_id ||
    !record.clock_in_at ||
    !record.clock_out_at ||
    record.status === "absent" ||
    record.status === "excused" ||
    record.status === "cancelled";

  if (shouldSkip) {
    return {
      success: true,
      insertedCount: 0,
      error: null,
    };
  }

  const { data: serviceBlocks, error: blocksError } = await supabase
    .from("scheduled_service_blocks")
    .select(
      `
      id,
      service_category_id,
      lesson_topic_id,
      staff_member_id,
      start_time,
      end_time,
      notes
    `
    )
    .eq("scheduled_shift_id", record.scheduled_shift_id)
    .order("start_time", { ascending: true });

  if (blocksError) {
    console.error("Error loading service blocks:", {
      message: blocksError.message,
      details: blocksError.details,
      hint: blocksError.hint,
      code: blocksError.code,
    });

    return {
      success: false,
      insertedCount: 0,
      error: blocksError,
    };
  }

  const clockInAt = new Date(record.clock_in_at);
  const clockOutAt = new Date(record.clock_out_at);

  if (
    Number.isNaN(clockInAt.getTime()) ||
    Number.isNaN(clockOutAt.getTime()) ||
    clockOutAt <= clockInAt
  ) {
    return {
      success: true,
      insertedCount: 0,
      error: null,
    };
  }

  const serviceDate =
    record.scheduled_shifts?.shift_date || record.attendance_date;

  const rows = (serviceBlocks || [])
    .map((block) => {
      const blockStartAt = buildDateTime(serviceDate, block.start_time);
      const blockEndAt = buildDateTime(serviceDate, block.end_time);

      if (!blockStartAt || !blockEndAt) return null;

      const overlap = calculateOverlap(
        clockInAt,
        clockOutAt,
        blockStartAt,
        blockEndAt
      );

      if (!overlap || overlap.hours <= 0) return null;

      return {
        attendance_record_id: record.id,
        scheduled_service_block_id: block.id,
        service_category_id: block.service_category_id,
        lesson_topic_id: block.lesson_topic_id || null,
        staff_member_id: block.staff_member_id || null,
        service_date: serviceDate,
        start_at: overlap.startAt.toISOString(),
        end_at: overlap.endAt.toISOString(),
        hours: overlap.hours,
        notes: block.notes || null,
      };
    })
    .filter(Boolean);

  if (rows.length === 0) {
    return {
      success: true,
      insertedCount: 0,
      error: null,
    };
  }

  const { error: insertError } = await supabase
    .from("attendance_service_hours")
    .insert(rows);

  if (insertError) {
    console.error("Error inserting recalculated service hours:", {
      message: insertError.message,
      details: insertError.details,
      hint: insertError.hint,
      code: insertError.code,
    });

    return {
      success: false,
      insertedCount: 0,
      error: insertError,
    };
  }

  return {
    success: true,
    insertedCount: rows.length,
    error: null,
  };
}

export async function recalculateServiceHoursForSchedule(scheduleId) {
  if (!scheduleId) {
    return {
      success: false,
      processedCount: 0,
      error: new Error("Missing schedule id."),
    };
  }

  const { data: records, error: recordsError } = await supabase
    .from("attendance_records")
    .select("id")
    .eq("scheduled_shift_id", scheduleId)
    .not("clock_in_at", "is", null)
    .not("clock_out_at", "is", null)
    .in("status", ["present", "late", "make_up"]);

  if (recordsError) {
    console.error("Error loading schedule attendance records:", {
      message: recordsError.message,
      details: recordsError.details,
      hint: recordsError.hint,
      code: recordsError.code,
    });

    return {
      success: false,
      processedCount: 0,
      error: recordsError,
    };
  }

  let processedCount = 0;

  for (const record of records || []) {
    const result = await recalculateAttendanceServiceHours(record.id);

    if (!result.success) {
      return {
        success: false,
        processedCount,
        error: result.error,
      };
    }

    processedCount += 1;
  }

  return {
    success: true,
    processedCount,
    error: null,
  };
}