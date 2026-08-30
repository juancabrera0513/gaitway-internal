import test from "node:test";
import assert from "node:assert/strict";
import {
  ATTENDANCE_PAGE_SIZE,
  getAttendancePagination,
} from "./attendancePagination.js";

test("builds inclusive Supabase ranges for attendance pages", () => {
  const pagination = getAttendancePagination(45, 2);

  assert.equal(ATTENDANCE_PAGE_SIZE, 20);
  assert.deepEqual(pagination, {
    currentPage: 2,
    totalPages: 3,
    startIndex: 20,
    endIndex: 40,
    queryFrom: 20,
    queryTo: 39,
    firstResult: 21,
    lastResult: 40,
  });
});

test("clamps the selected page when filtering reduces the result count", () => {
  const pagination = getAttendancePagination(7, 8);

  assert.equal(pagination.currentPage, 1);
  assert.equal(pagination.totalPages, 1);
  assert.equal(pagination.firstResult, 1);
  assert.equal(pagination.lastResult, 7);
});

test("returns an empty visual range when no attendance records match", () => {
  const pagination = getAttendancePagination(0, 1);

  assert.deepEqual(pagination, {
    currentPage: 1,
    totalPages: 1,
    startIndex: 0,
    endIndex: 0,
    queryFrom: 0,
    queryTo: 19,
    firstResult: 0,
    lastResult: 0,
  });
});
