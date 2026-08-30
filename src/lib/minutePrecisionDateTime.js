export function toDatetimeLocal(value) {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const offset = date.getTimezoneOffset();
  const localDate = new Date(date.getTime() - offset * 60 * 1000);

  return localDate.toISOString().slice(0, 16);
}

export function resolveEditedDateTime(value, originalValue) {
  if (originalValue && value === toDatetimeLocal(originalValue)) {
    return originalValue;
  }

  if (!value) return null;

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function getDisplayedMinutesBetween(startValue, endValue) {
  const displayedStart = toDatetimeLocal(startValue);
  const displayedEnd = toDatetimeLocal(endValue);

  if (!displayedStart || !displayedEnd) return 0;

  const startAt = new Date(displayedStart);
  const endAt = new Date(displayedEnd);

  if (
    Number.isNaN(startAt.getTime()) ||
    Number.isNaN(endAt.getTime()) ||
    endAt <= startAt
  ) {
    return 0;
  }

  return Math.floor((endAt.getTime() - startAt.getTime()) / 60000);
}

export function hasSameExactTimestamp(firstValue, secondValue) {
  const firstDate = new Date(firstValue || "");
  const secondDate = new Date(secondValue || "");

  return (
    !Number.isNaN(firstDate.getTime()) &&
    !Number.isNaN(secondDate.getTime()) &&
    firstDate.getTime() === secondDate.getTime()
  );
}
