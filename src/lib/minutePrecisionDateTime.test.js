import test from "node:test";
import assert from "node:assert/strict";
import {
  getDisplayedMinutesBetween,
  hasSameExactTimestamp,
  resolveEditedDateTime,
  toDatetimeLocal,
} from "./minutePrecisionDateTime.js";

test("projects exact timestamps onto the minute precision shown by the editor", () => {
  assert.equal(
    getDisplayedMinutesBetween(
      "2026-08-28T19:19:51.442Z",
      "2026-08-28T21:48:29.117Z"
    ),
    149
  );
});

test("projects intervals that cross midnight", () => {
  assert.equal(
    getDisplayedMinutesBetween(
      "2026-08-29T04:50:30.000Z",
      "2026-08-29T05:10:15.000Z"
    ),
    20
  );
});

test("preserves an exact timestamp when its displayed minute is unchanged", () => {
  const originalValue = "2026-08-28T19:19:51.442Z";

  assert.equal(
    resolveEditedDateTime(toDatetimeLocal(originalValue), originalValue),
    originalValue
  );
});

test("creates a minute-aligned timestamp after a visible edit", () => {
  const originalValue = "2026-08-28T19:19:51.442Z";
  const editedValue = toDatetimeLocal("2026-08-28T19:20:00.000Z");
  const resolvedValue = resolveEditedDateTime(editedValue, originalValue);

  assert.equal(new Date(resolvedValue).getSeconds(), 0);
  assert.equal(new Date(resolvedValue).getMilliseconds(), 0);
  assert.equal(hasSameExactTimestamp(resolvedValue, originalValue), false);
});

test("recognizes equivalent ISO timestamps", () => {
  assert.equal(
    hasSameExactTimestamp(
      "2026-08-28T19:19:51.442Z",
      "2026-08-28T14:19:51.442-05:00"
    ),
    true
  );
});
