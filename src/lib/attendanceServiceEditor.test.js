import test from "node:test";
import assert from "node:assert/strict";
import {
  buildServiceAllocations,
  buildServiceEditorRpcAllocations,
  createServiceAllocationForFirstGap,
  getServiceEditorSummary,
  resolveEditedDateTime,
  saveAttendanceServiceEdit,
  validateAttendanceServiceEdit,
} from "./attendanceServiceEditor.js";

test("builds editable allocations in chronological order without moving them", () => {
  const allocations = buildServiceAllocations([
    {
      id: "2",
      start_at: "2026-07-24T22:00:00.000Z",
      end_at: "2026-07-24T22:30:00.000Z",
      hours: 0.5,
      service_category_id: "category-2",
      lesson_topic_id: null,
      staff_member_id: "staff-2",
      notes: null,
    },
    {
      id: "1",
      start_at: "2026-07-24T21:00:00.000Z",
      end_at: "2026-07-24T22:00:00.000Z",
      hours: 1,
      service_category_id: "category-1",
      lesson_topic_id: "topic-1",
      staff_member_id: "staff-1",
      notes: "Lesson note",
    },
  ]);

  assert.deepEqual(
    allocations.map((allocation) => allocation.minutes),
    ["60", "30"]
  );
  assert.equal(
    new Date(allocations[0].start_at).getTime(),
    new Date("2026-07-24T21:00:00.000Z").getTime()
  );
  assert.equal(allocations[0].original_start_at, "2026-07-24T21:00:00.000Z");
  assert.equal(allocations[0].original_end_at, "2026-07-24T22:00:00.000Z");
  assert.equal(allocations[0].lesson_topic_id, "topic-1");
  assert.equal(allocations[1].staff_member_id, "staff-2");
});

test("summarizes available, assigned, and remaining minutes", () => {
  const summary = getServiceEditorSummary({
    clockInAt: "2026-07-24T15:55:00",
    clockOutAt: "2026-07-24T17:45:00",
    allocations: [{ minutes: "60" }, { minutes: "30" }],
  });

  assert.deepEqual(summary, {
    availableMinutes: 110,
    assignedMinutes: 90,
    remainingMinutes: 20,
  });
});

test("starts a new service in the first uncovered interval", () => {
  const allocation = createServiceAllocationForFirstGap({
    clockInAt: "2026-07-24T15:00:00",
    clockOutAt: "2026-07-24T17:00:00",
    allocations: [
      {
        start_at: "2026-07-24T15:30:00",
        minutes: "30",
      },
    ],
  });

  assert.equal(allocation.start_at, "2026-07-24T15:00");
  assert.equal(allocation.minutes, "30");
});

test("rejects overlaps, out-of-range services, and incomplete entries", () => {
  const result = validateAttendanceServiceEdit({
    clockInAt: "2026-07-24T15:55:00",
    clockOutAt: "2026-07-24T17:45:00",
    allocations: [
      {
        service_category_id: "",
        start_at: "2026-07-24T15:55:00",
        minutes: "60",
      },
      {
        service_category_id: "category-2",
        start_at: "2026-07-24T16:30:00",
        minutes: "90",
      },
      {
        service_category_id: "category-3",
        start_at: "",
        minutes: "1.5",
      },
    ],
    reason: "",
  });

  assert.equal(result.isValid, false);
  assert.match(result.errors.join(" "), /requires a category/);
  assert.match(result.errors.join(" "), /requires a start time/);
  assert.match(result.errors.join(" "), /whole number of minutes/);
  assert.match(result.errors.join(" "), /must stay within/);
  assert.match(result.errors.join(" "), /overlaps another service/);
  assert.match(result.errors.join(" "), /exceed the available time/);
  assert.match(result.errors.join(" "), /reason is required/);
});

test("normalizes and orders allocations for the atomic RPC", () => {
  assert.deepEqual(
    buildServiceEditorRpcAllocations([
      {
        service_category_id: "category-2",
        lesson_topic_id: "",
        staff_member_id: "",
        start_at: "2026-07-24T16:40:00.000Z",
        minutes: "30",
        notes: "",
      },
      {
        service_category_id: "category-1",
        lesson_topic_id: "topic-1",
        staff_member_id: "staff-1",
        start_at: "2026-07-24T15:55:00.000Z",
        minutes: "45",
        notes: "  Reviewed lesson  ",
      },
    ]),
    [
      {
        service_category_id: "category-1",
        lesson_topic_id: "topic-1",
        staff_member_id: "staff-1",
        start_at: "2026-07-24T15:55:00.000Z",
        end_at: "2026-07-24T16:40:00.000Z",
        notes: "Reviewed lesson",
      },
      {
        service_category_id: "category-2",
        lesson_topic_id: null,
        staff_member_id: null,
        start_at: "2026-07-24T16:40:00.000Z",
        end_at: "2026-07-24T17:10:00.000Z",
        notes: null,
      },
    ]
  );
});

test("preserves exact service timestamps when displayed values are unchanged", () => {
  const localOriginalStart = new Date("2026-07-24T15:55:23.000Z");
  const offset = localOriginalStart.getTimezoneOffset();
  const displayedStart = new Date(
    localOriginalStart.getTime() - offset * 60000
  )
    .toISOString()
    .slice(0, 16);
  const [preserved] = buildServiceEditorRpcAllocations([
    {
      service_category_id: "category-1",
      lesson_topic_id: "",
      staff_member_id: "",
      start_at: displayedStart,
      original_start_at: "2026-07-24T15:55:23.000Z",
      original_end_at: "2026-07-24T17:45:23.000Z",
      minutes: "110",
      notes: "",
    },
  ]);

  assert.equal(preserved.start_at, "2026-07-24T15:55:23.000Z");
  assert.equal(preserved.end_at, "2026-07-24T17:45:23.000Z");
});

test("does not stretch a valid existing service to nearby attendance boundaries", () => {
  const serviceStart = "2026-07-24T15:55:23.000Z";
  const serviceEnd = "2026-07-24T17:45:23.000Z";
  const localServiceStart = new Date(serviceStart);
  const offset = localServiceStart.getTimezoneOffset();
  const displayedStart = new Date(
    localServiceStart.getTime() - offset * 60000
  )
    .toISOString()
    .slice(0, 16);
  const [preserved] = buildServiceEditorRpcAllocations(
    [
      {
        service_category_id: "category-1",
        start_at: displayedStart,
        original_start_at: serviceStart,
        original_end_at: serviceEnd,
        minutes: "110",
      },
    ],
    {
      clockInAt: "2026-07-24T15:55:10.000Z",
      clockOutAt: "2026-07-24T17:45:59.000Z",
    }
  );

  assert.equal(preserved.start_at, serviceStart);
  assert.equal(preserved.end_at, serviceEnd);
});

test("snaps minute-only service boundaries to exact attendance timestamps", () => {
  const exactClockIn = "2026-08-28T19:19:51.442Z";
  const exactClockOut = "2026-08-28T21:48:29.117Z";
  const clockInDate = new Date(exactClockIn);
  const offset = clockInDate.getTimezoneOffset();
  const displayedClockIn = new Date(
    clockInDate.getTime() - offset * 60000
  )
    .toISOString()
    .slice(0, 16);

  const [allocation] = buildServiceEditorRpcAllocations(
    [
      {
        service_category_id: "category-1",
        lesson_topic_id: "topic-1",
        staff_member_id: "staff-1",
        start_at: displayedClockIn,
        minutes: "149",
        notes: "",
      },
    ],
    {
      clockInAt: exactClockIn,
      clockOutAt: exactClockOut,
    }
  );

  assert.equal(allocation.start_at, exactClockIn);
  assert.equal(allocation.end_at, exactClockOut);
});

test("clamps a legacy service up to one minute past attendance", () => {
  const exactClockIn = "2026-08-28T19:19:51.442Z";
  const exactClockOut = "2026-08-28T21:48:29.117Z";
  const legacyServiceEnd = "2026-08-28T21:49:29.117Z";
  const clockInDate = new Date(exactClockIn);
  const offset = clockInDate.getTimezoneOffset();
  const displayedClockIn = new Date(
    clockInDate.getTime() - offset * 60000
  )
    .toISOString()
    .slice(0, 16);

  const [allocation] = buildServiceEditorRpcAllocations(
    [
      {
        service_category_id: "category-1",
        start_at: displayedClockIn,
        original_start_at: exactClockIn,
        original_end_at: legacyServiceEnd,
        minutes: "149",
      },
    ],
    {
      clockInAt: exactClockIn,
      clockOutAt: exactClockOut,
    }
  );

  assert.equal(allocation.start_at, exactClockIn);
  assert.equal(allocation.end_at, exactClockOut);
});

test("chains new services at an exact hidden-second boundary", () => {
  const exactClockIn = "2026-08-28T19:19:51.442Z";
  const exactClockOut = "2026-08-28T21:19:51.442Z";
  const clockInDate = new Date(exactClockIn);
  const offset = clockInDate.getTimezoneOffset();
  const displayedClockIn = new Date(
    clockInDate.getTime() - offset * 60000
  )
    .toISOString()
    .slice(0, 16);
  const displayedSecondStart = new Date(
    clockInDate.getTime() + 60 * 60000 - offset * 60000
  )
    .toISOString()
    .slice(0, 16);

  const allocations = buildServiceEditorRpcAllocations(
    [
      {
        service_category_id: "category-1",
        start_at: displayedClockIn,
        minutes: "60",
      },
      {
        service_category_id: "category-2",
        start_at: displayedSecondStart,
        minutes: "60",
      },
    ],
    {
      clockInAt: exactClockIn,
      clockOutAt: exactClockOut,
    }
  );

  assert.equal(allocations[0].start_at, exactClockIn);
  assert.equal(allocations[0].end_at, allocations[1].start_at);
  assert.equal(allocations[1].end_at, exactClockOut);
});

test("ends a fully assigned rounded range at its exact boundary", () => {
  const exactStart = "2026-08-28T19:19:10.000Z";
  const exactEnd = "2026-08-28T21:47:40.000Z";
  const [allocation] = buildServiceEditorRpcAllocations(
    [
      {
        service_category_id: "category-1",
        start_at: exactStart,
        minutes: "149",
      },
    ],
    {
      clockInAt: exactStart,
      clockOutAt: exactEnd,
      fillExactRange: true,
    }
  );

  assert.equal(allocation.start_at, exactStart);
  assert.equal(allocation.end_at, exactEnd);
});

test("preserves exact clock timestamps when the displayed minute is unchanged", () => {
  const originalValue = "2026-07-24T15:55:23.000Z";
  const originalDate = new Date(originalValue);
  const offset = originalDate.getTimezoneOffset();
  const displayedValue = new Date(originalDate.getTime() - offset * 60000)
    .toISOString()
    .slice(0, 16);

  assert.equal(resolveEditedDateTime(displayedValue, originalValue), originalValue);
});

test("saves through the atomic attendance RPC", async () => {
  let rpcName = "";
  let rpcPayload = null;
  const result = await saveAttendanceServiceEdit({
    client: {
      async rpc(name, payload) {
        rpcName = name;
        rpcPayload = payload;
        return { data: "attendance-1", error: null };
      },
    },
    attendanceRecordId: "attendance-1",
    expectedUpdatedAt: "2026-08-13T00:00:00.000Z",
    clockInAt: "2026-07-24T15:55:00.000Z",
    clockOutAt: "2026-07-24T17:45:00.000Z",
    allocations: [],
    reason: "  Confirmed allocation  ",
  });

  assert.equal(rpcName, "update_attendance_and_service_hours_atomic");
  assert.equal(rpcPayload.p_reason, "Confirmed allocation");
  assert.deepEqual(rpcPayload.p_allocations, []);
  assert.equal(result.success, true);
  assert.equal(result.attendanceRecordId, "attendance-1");
});
