import test from "node:test";
import assert from "node:assert/strict";
import { hasPendingClockTime, reviewReason, automaticLimit, scheduleRange } from "./afterSchedule.js";
import { buildServiceRowsForAttendance } from "./serviceCalculation.js";

const settings = { review_minutes: 240, protect_overnight: true };
const at = time => new Date("2026-12-01T" + time);
const shift = {
  shift_date: "2026-12-01", start_time: "09:00", end_time: "15:00",
  staff_member_id: "fallback",
  scheduled_service_blocks: [
    { id: "2", start_time: "12:30", end_time: "15:00", service_category_id: "barn",
      staff_member_id: "emily", lesson_topic_id: "cleaning" },
    { id: "1", start_time: "09:00", end_time: "12:00", service_category_id: "riding" },
  ],
};
const range = scheduleRange(shift);
const record = {
  id: "a", participant_id: "p", clock_session_id: "s", scheduled_shift_id: "shift",
  clock_in_at: at("08:45"), clock_out_at: at("15:45"), scheduled_shifts: shift,
  after_shift_minutes: 240,
};
const calculate = (overrides = {}, assignedIntervals = []) =>
  buildServiceRowsForAttendance({ attendance: { ...record, ...overrides }, assignedIntervals });

test("inclusive cutoff uses exact timestamps, not rounded report hours", () => {
  for (const [time, reason] of [["15:00", null], ["18:59:59.999", null],
    ["19:00", "overdue"], ["22:00", "overdue"]]) {
    const end = at(time);
    assert.equal(reviewReason(at("09:00"), end, [range], settings), reason);
    const limit = automaticLimit({ ...record, clock_out_at: end }, [range], 0);
    assert.equal(limit, time === "18:59:59.999" ? 240 : null);
  }
  assert.equal(reviewReason(at("09:00"), at("16:00"), [range],
    { ...settings, review_minutes: 60 }), "overdue");
  assert.equal(reviewReason(at("09:00"), at("16:00"), [range], null), "settings_unavailable");
});

test("a second schedule tomorrow cannot mask an overnight clock out", () => {
  const next = scheduleRange({ ...shift, shift_date: "2026-12-02" });
  const end = new Date("2026-12-02T10:00");
  assert.equal(reviewReason(at("09:00"), end, [range, next], settings), "overnight");
  assert.equal(reviewReason(at("09:00"), end, [], settings), "overnight");
  assert.equal(reviewReason(at("09:00"), end, [range, next],
    { ...settings, protect_overnight: false }), null);
});

test("a scheduled night shift can finish normally and still has a limit", () => {
  const night = { ...shift, start_time: "22:00", end_time: "02:00",
    scheduled_service_blocks: [{ ...shift.scheduled_service_blocks[0],
      start_time: "00:30", end_time: "02:00" }] };
  const schedules = [scheduleRange(night)];
  const end = new Date("2026-12-02T02:30");
  assert.equal(reviewReason(at("22:00"), end, schedules, settings), null);
  assert.equal(reviewReason(at("22:00"), new Date("2026-12-02T06:00"), schedules, settings), "overdue");
  const { serviceRows } = calculate({ scheduled_shifts: night, clock_in_at: at("22:00"), clock_out_at: end });
  assert.deepEqual(serviceRows.map(s => s.hours), [1.5, 0.5]);
});

test("pending sessions defer absence only for overlapping participant schedules", () => {
  assert.equal(hasPendingClockTime(record, [record]), true);
  assert.equal(hasPendingClockTime(record, [{ ...record, clock_out_at: null }]), true);
  assert.equal(hasPendingClockTime(record, [{ ...record, participant_id: "other" }]), false);
  assert.equal(hasPendingClockTime(record, [{ ...record, clock_out_at: at("09:00") }]), false);
  assert.equal(hasPendingClockTime(record, [{ ...record, clock_in_at: at("15:00") }]), false);
});

test("only the final schedule gets extra time", () => {
  const second = scheduleRange({ ...shift, start_time: "16:00", end_time: "17:00" });
  const session = { ...record, clock_out_at: at("17:30") };
  assert.equal(automaticLimit(session, [range, second], 0), null);
  assert.equal(automaticLimit(session, [range, second], 1), 240);
  assert.equal(automaticLimit({ ...session, after_shift_minutes: null }, [second], 0), null);
});

test("preserves early time, internal gaps and the final scheduled row", () => {
  const { serviceRows, unassignedRows } = calculate();
  assert.deepEqual(unassignedRows.map(r => [r.reason, r.hours]),
    [["before_shift", 0.25], ["outside_service_blocks", 0.5]]);
  assert.deepEqual(serviceRows.map(r => r.hours), [3, 2.5, 0.75]);
  assert.equal(serviceRows[1].end_at, at("15:00").toISOString());
  const tail = serviceRows[2];
  assert.equal(tail.auto_after_shift, true);
  assert.equal(tail.start_at, at("15:00").toISOString());
  assert.equal(tail.end_at, at("15:45").toISOString());
  assert.equal(tail.approval_status, "approved");
  assert.deepEqual([tail.service_category_id, tail.lesson_topic_id, tail.staff_member_id],
    ["barn", "cleaning", "emily"]);
});

test("an uncovered final half hour stays pending and missing staff uses shift fallback", () => {
  const { serviceRows, unassignedRows } = calculate({ scheduled_shifts: {
    ...shift, scheduled_service_blocks: [{ ...shift.scheduled_service_blocks[0],
      end_time: "14:30", staff_member_id: null }] } });
  assert.equal(unassignedRows.at(-1).hours, 0.5);
  assert.equal(serviceRows.at(-1).staff_member_id, "fallback");
  assert.equal(serviceRows.at(-1).hours, 0.75);
});

test("previously assigned intervals are excluded even inside overtime", () => {
  const { serviceRows } = calculate({}, [{ startAt: at("15:15"), endAt: at("15:30") }]);
  assert.deepEqual(serviceRows.filter(r => r.auto_after_shift).map(r => r.hours), [0.25, 0.25]);
});

test("no automatic service for legacy, overridden, long, missing or early records", () => {
  for (const overrides of [{ after_shift_minutes: null }, { service_hours_overridden: true },
    { clock_out_at: at("19:00") }, { clock_out_at: at("14:30") }, { scheduled_shifts: null },
    { scheduled_shifts: { ...shift, scheduled_service_blocks: [] } }]) {
    assert.equal(calculate(overrides).serviceRows.some(r => r.auto_after_shift), false);
  }
  assert.equal(calculate({ after_shift_minutes: null }).unassignedRows.at(-1).reason, "after_shift");
});
