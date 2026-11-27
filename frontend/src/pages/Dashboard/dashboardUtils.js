const US_TIMEZONE = 'America/New_York';

export const STATUS_COLORS = {
  Present: '#10b981',
  'Missing Timeout': '#f59e0b',
  Absent: '#ef4444',
  Leave: '#8b5cf6',
  Holiday: '#06b6d4',
  Rescheduled: '#6366f1',
};

export const LEAVE_TYPE_COLORS = {
  Leave: '#6366f1',
  'Sick Leave': '#f59e0b',
  'Emergency Leave': '#ef4444',
  'Paid Day Off': '#10b981',
  'Maternity Leave': '#ec4899',
  'Paternity Leave': '#06b6d4',
  Other: '#8b5cf6',
};

export function safeParseJson(payload) {
  if (typeof payload !== 'string') return payload;
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

export function getUSDateStr(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: US_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function shiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function enumerateDates(startStr, endStr) {
  const dates = [];
  let cursor = startStr;
  let guard = 0;
  while (cursor <= endStr && guard < 366) {
    dates.push(cursor);
    cursor = shiftDateStr(cursor, 1);
    guard += 1;
  }
  return dates;
}

export function diffDaysInclusive(startStr, endStr) {
  const [sy, sm, sd] = startStr.split('-').map(Number);
  const [ey, em, ed] = endStr.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((endUtc - startUtc) / 86400000) + 1);
}

export function getDefaultWeekStart(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = dt.getUTCDay(); // 0=Sun .. 4=Thu .. 6=Sat
  const diff = (dayOfWeek + 7 - 4) % 7;
  dt.setUTCDate(dt.getUTCDate() - diff);
  return dt.toISOString().slice(0, 10);
}

export function getDateRangeBounds(timeframe, todayStr) {
  if (timeframe === '1d') {
    const prev = shiftDateStr(todayStr, -1);
    return {
      start: todayStr,
      end: todayStr,
      prevStart: prev,
      prevEnd: prev,
      days: [todayStr],
      compareText: 'vs. prev day',
      isMonthScoped: false,
    };
  }

  if (timeframe === 'month') {
    const start = `${todayStr.slice(0, 7)}-01`;
    const [y, m, d] = todayStr.split('-').map(Number);
    const prevMonthEnd = new Date(Date.UTC(y, m - 1, 0));
    const prevStart = new Date(Date.UTC(prevMonthEnd.getUTCFullYear(), prevMonthEnd.getUTCMonth(), 1));
    const prevEndDay = Math.min(d, prevMonthEnd.getUTCDate());
    const prevEnd = new Date(Date.UTC(prevMonthEnd.getUTCFullYear(), prevMonthEnd.getUTCMonth(), prevEndDay));
    return {
      start,
      end: todayStr,
      prevStart: prevStart.toISOString().slice(0, 10),
      prevEnd: prevEnd.toISOString().slice(0, 10),
      days: enumerateDates(start, todayStr),
      compareText: 'vs. prev MTD',
      isMonthScoped: true,
    };
  }

  const daysCount = timeframe === '7d' ? 7 : timeframe === '14d' ? 14 : timeframe === '90d' ? 90 : 30;
  const start = shiftDateStr(todayStr, -(daysCount - 1));
  const prevEnd = shiftDateStr(start, -1);
  const prevStart = shiftDateStr(prevEnd, -(daysCount - 1));

  return {
    start,
    end: todayStr,
    prevStart,
    prevEnd,
    days: enumerateDates(start, todayStr),
    compareText: `vs. prev ${daysCount}d`,
    isMonthScoped: daysCount >= 28,
  };
}

export function getFilterRangeBounds(filterConfig, todayStr) {
  const { mode = 'preset', timeframe = '14d', selectedDate, selectedWeek, selectedMonth, customStart, customEnd } =
    filterConfig || {};

  if (mode === 'day') {
    const target = selectedDate || todayStr;
    const prev = shiftDateStr(target, -1);
    return {
      start: target,
      end: target,
      prevStart: prev,
      prevEnd: prev,
      days: [target],
      compareText: 'vs. prev day',
      isMonthScoped: false,
    };
  }

  if (mode === 'week') {
    const start = selectedWeek || getDefaultWeekStart(todayStr);
    const end = shiftDateStr(start, 6);
    const prevStart = shiftDateStr(start, -7);
    const prevEnd = shiftDateStr(start, -1);
    return {
      start,
      end,
      prevStart,
      prevEnd,
      days: enumerateDates(start, end),
      compareText: 'vs. prev week',
      isMonthScoped: false,
    };
  }

  if (mode === 'month') {
    const monthVal = selectedMonth || todayStr.slice(0, 7);
    const [y, m] = monthVal.split('-').map(Number);
    const startDt = new Date(Date.UTC(y, m - 1, 1));
    const endDt = new Date(Date.UTC(y, m, 0));
    const prevStartDt = new Date(Date.UTC(y, m - 2, 1));
    const prevEndDt = new Date(Date.UTC(y, m - 1, 0));
    const start = startDt.toISOString().slice(0, 10);
    const end = endDt.toISOString().slice(0, 10);
    return {
      start,
      end,
      prevStart: prevStartDt.toISOString().slice(0, 10),
      prevEnd: prevEndDt.toISOString().slice(0, 10),
      days: enumerateDates(start, end),
      compareText: 'vs. prev month',
      isMonthScoped: true,
    };
  }

  if (mode === 'custom') {
    let start = customStart || shiftDateStr(todayStr, -13);
    let end = customEnd || todayStr;
    if (start > end) {
      [start, end] = [end, start];
    }
    const daysCount = diffDaysInclusive(start, end);
    const prevEnd = shiftDateStr(start, -1);
    const prevStart = shiftDateStr(prevEnd, -(daysCount - 1));
    return {
      start,
      end,
      prevStart,
      prevEnd,
      days: enumerateDates(start, end),
      compareText: daysCount === 1 ? 'vs. prev day' : `vs. prev ${daysCount}d`,
      isMonthScoped: daysCount >= 28,
    };
  }

  return getDateRangeBounds(timeframe, todayStr);
}

export function computeManualOtForRange(
  overtimeEntries,
  startStr,
  endStr,
  { isMonthScoped = false, workforceFilter = 'all', scopedUserIds = null } = {}
) {
  const startMonth = startStr.slice(0, 7);
  const endMonth = endStr.slice(0, 7);

  return overtimeEntries.reduce((sum, entry) => {
    if (workforceFilter !== 'all' && scopedUserIds && !scopedUserIds.has(String(entry.user_id))) {
      return sum;
    }
    if (entry.period_type === 'day' && entry.period_value >= startStr && entry.period_value <= endStr) {
      return sum + (Number(entry.ot_amount) || 0);
    }
    if (entry.period_type === 'week' && entry.period_value >= startStr && entry.period_value <= endStr) {
      return sum + (Number(entry.ot_amount) || 0);
    }
    if (
      isMonthScoped &&
      entry.period_type === 'month' &&
      entry.period_value >= startMonth &&
      entry.period_value <= endMonth
    ) {
      return sum + (Number(entry.ot_amount) || 0);
    }
    return sum;
  }, 0);
}

export function formatShortDate(dateStr, includeYear = false) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(includeYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}

export function formatTime12h(datetimeStr) {
  if (!datetimeStr) return '—';
  const str = String(datetimeStr).trim();
  if (!str || str.includes('1900-01-01') || str.includes('0000-00-00')) return '—';
  const timePart = str.includes(' ') ? str.split(' ')[1] : str;
  if (!timePart || !timePart.includes(':')) return '—';
  const [hStr, mStr] = timePart.split(':');
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h)) return '—';
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${mStr} ${period}`;
}

export function formatRelativeTimestamp(ts) {
  if (!ts) return '—';
  const normalized = String(ts).replace(' ', 'T');
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return String(ts);
  const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatCurrency(amount, compact = false) {
  const num = Number(amount) || 0;
  if (compact && Math.abs(num) >= 1000) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(num);
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatHours(val) {
  const num = Number(val) || 0;
  return `${num.toFixed(1)}h`;
}

export function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function isValidPunch(val) {
  if (!val) return false;
  const s = String(val).trim();
  return s !== '' && !s.includes('1900-01-01') && !s.includes('0000-00-00') && s >= '2000-01-01';
}

export function isEmployeeOnline(lastActiveStr) {
  if (!lastActiveStr) return false;
  const dt = new Date(String(lastActiveStr).replace(' ', 'T'));
  if (Number.isNaN(dt.getTime())) return false;
  const diffMinutes = (Date.now() - dt.getTime()) / 60000;
  return diffMinutes >= -5 && diffMinutes <= 10;
}

export function getInitials(name) {
  if (!name) return 'U';
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function resolveAvatarUrl(profilePicture, apiBase) {
  if (!profilePicture) return null;
  if (profilePicture.startsWith('http') || profilePicture.startsWith('data:image')) {
    return profilePicture;
  }
  if (profilePicture.startsWith('img/')) {
    return `/${profilePicture}`;
  }
  return `${apiBase.replace('/api', '')}/${profilePicture}`;
}

export function computeRecordHoursSplit(record) {
  const total = Number(record.total_hours) || 0;
  const empType = record.employee_type || 'Timed';
  const threshold = empType === 'Fixed' ? 10 : 8;
  const status = record.status || '';
  if (['Absent', 'Holiday', 'Rescheduled'].includes(status) || total <= 0) {
    return { total: 0, regular: 0, overtime: 0 };
  }
  const regular = Math.min(total, threshold);
  const overtime = Math.max(0, total - threshold);
  return { total, regular, overtime };
}

export function computeDelta(current, previous) {
  if (previous === 0 && current === 0) return { pct: 0, direction: 'neutral', label: '0.0%' };
  if (previous === 0) return { pct: 100, direction: 'up', label: '+100%' };
  const raw = ((current - previous) / Math.abs(previous)) * 100;
  const rounded = Math.round(raw * 10) / 10;
  return {
    pct: rounded,
    direction: rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'neutral',
    label: `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}%`,
  };
}

export function groupPendingCalendarRequests(events) {
  const pending = events.filter((evt) => evt.status === 'pending' && !evt._isHoliday && !evt._isVirtual);
  const sorted = [...pending].sort((a, b) => {
    if (String(a.user_id) !== String(b.user_id)) return Number(a.user_id) - Number(b.user_id);
    if ((a.event_type || '') !== (b.event_type || '')) return (a.event_type || '').localeCompare(b.event_type || '');
    if ((a.title || '') !== (b.title || '')) return (a.title || '').localeCompare(b.title || '');
    return new Date(a.event_date) - new Date(b.event_date);
  });

  const grouped = [];
  let currentGroup = null;

  for (const req of sorted) {
    if (!currentGroup) {
      currentGroup = {
        ...req,
        isLeave: false,
        event_ids: [req.id],
        start_date: req.event_date,
        end_date: req.event_date,
      };
      grouped.push(currentGroup);
      continue;
    }

    const prevDate = new Date(currentGroup.end_date);
    const currDate = new Date(req.event_date);
    const diffDays = Math.round(Math.abs(currDate - prevDate) / (1000 * 60 * 60 * 24));

    if (
      String(currentGroup.user_id) === String(req.user_id) &&
      currentGroup.event_type === req.event_type &&
      currentGroup.title === req.title &&
      diffDays === 1
    ) {
      currentGroup.end_date = req.event_date;
      currentGroup.event_ids.push(req.id);
    } else {
      currentGroup = {
        ...req,
        isLeave: false,
        event_ids: [req.id],
        start_date: req.event_date,
        end_date: req.event_date,
      };
      grouped.push(currentGroup);
    }
  }

  return grouped;
}

export function getLogCategory(action = '') {
  const upper = action.toUpperCase();
  if (upper.includes('LOGIN') || upper.includes('LOGOUT') || upper.includes('AUTH')) {
    return { label: 'Auth', tone: 'blue' };
  }
  if (upper.includes('DELETE') || upper.includes('REJECT')) {
    return { label: 'Risk', tone: 'red' };
  }
  if (upper.includes('EDIT') || upper.includes('UPDATE') || upper.includes('OVERTIME')) {
    return { label: 'Edit', tone: 'amber' };
  }
  if (upper.includes('LEAVE') || upper.includes('ASSIGN') || upper.includes('APPROV')) {
    return { label: 'Leave', tone: 'violet' };
  }
  if (upper.includes('DTR')) {
    return { label: 'Time', tone: 'emerald' };
  }
  return { label: 'System', tone: 'slate' };
}
