function pad(value) {
  return String(value).padStart(2, '0');
}

function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(value = new Date()) {
  const date = toDate(value) || new Date();
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function endOfDay(value = new Date()) {
  const start = startOfDay(value);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
}

function formatDateKey(value = new Date()) {
  const date = toDate(value) || new Date();
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

const formatterCache = new Map();

function isValidTimeZone(timeZone) {
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: String(timeZone) });
    return true;
  } catch (error) {
    return false;
  }
}

function normalizeTimeZone(timeZone, fallback = 'UTC') {
  if (isValidTimeZone(timeZone)) return String(timeZone);
  return isValidTimeZone(fallback) ? String(fallback) : 'UTC';
}

function getFormatter(timeZone) {
  const tz = normalizeTimeZone(timeZone);
  if (!formatterCache.has(tz)) {
    formatterCache.set(
      tz,
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
    );
  }
  return formatterCache.get(tz);
}

function getDatePartsInTimeZone(value = new Date(), timeZone = 'UTC') {
  const date = toDate(value) || new Date();
  const tz = normalizeTimeZone(timeZone);
  const parts = {};
  for (const part of getFormatter(tz).formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour === 24 ? 0 : parts.hour,
    minute: parts.minute,
    second: parts.second,
    weekday: new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay(),
  };
}

function formatDateKeyInTimeZone(value = new Date(), timeZone = 'UTC') {
  const parts = getDatePartsInTimeZone(value, timeZone);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

function timeZoneOffsetMs(date, timeZone = 'UTC') {
  const parts = getDatePartsInTimeZone(date, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * Converts wall-clock time in a time zone into the matching UTC Date.
 */
function zonedDateTimeToUtc({ year, month, day, hour = 0, minute = 0, second = 0 }, timeZone = 'UTC') {
  const tz = normalizeTimeZone(timeZone);
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  if (tz === 'UTC') return new Date(guess);
  const firstPass = new Date(guess - timeZoneOffsetMs(new Date(guess), tz));
  return new Date(guess - timeZoneOffsetMs(firstPass, tz));
}

function localDayStartUtc(value = new Date(), timeZone = 'UTC') {
  const parts = getDatePartsInTimeZone(value, timeZone);
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
}

function addDays(value, days) {
  const date = toDate(value) || new Date();
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function addMinutes(value, minutes) {
  const date = toDate(value) || new Date();
  return new Date(date.getTime() + minutes * 60 * 1000);
}

function diffMinutes(start, end) {
  const a = toDate(start);
  const b = toDate(end);
  if (!a || !b) return 0;
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));
}

function minutesToHours(minutes) {
  return Math.round((Number(minutes || 0) / 60) * 100) / 100;
}

function startOfMonth(value = new Date()) {
  const date = toDate(value) || new Date();
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function endOfMonth(value = new Date()) {
  const date = toDate(value) || new Date();
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) - 1);
}

function parseTimeToMinutes(time) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time || ''));
  if (!match) return null;
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

function dateAtTime(dateValue, timeValue) {
  const base = startOfDay(dateValue);
  const minutes = parseTimeToMinutes(timeValue);
  if (minutes === null) return base;
  return new Date(base.getTime() + minutes * 60000);
}

function buildDateFilter(field, startDate, endDate) {
  const filter = {};
  const start = toDate(startDate);
  const end = toDate(endDate);
  if (start) filter.$gte = start;
  if (end) filter.$lte = end;
  return Object.keys(filter).length ? { [field]: filter } : {};
}

module.exports = {
  toDate,
  startOfDay,
  endOfDay,
  formatDateKey,
  isValidTimeZone,
  normalizeTimeZone,
  getDatePartsInTimeZone,
  formatDateKeyInTimeZone,
  zonedDateTimeToUtc,
  localDayStartUtc,
  addDays,
  addMinutes,
  diffMinutes,
  minutesToHours,
  startOfMonth,
  endOfMonth,
  parseTimeToMinutes,
  dateAtTime,
  buildDateFilter,
};
