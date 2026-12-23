import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  Bell,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  DollarSign,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Inbox,
  Info,
  Mail,
  Paperclip,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import API_BASE from '../../config/api';
import { useNotification } from '../../context/NotificationContext';
import {
  STATUS_COLORS,
  safeParseJson,
  getUSDateStr,
  shiftDateStr,
  getDefaultWeekStart,
  getDateRangeBounds,
  getFilterRangeBounds,
  computeManualOtForRange,
  formatShortDate,
  formatTime12h,
  formatRelativeTimestamp,
  formatCurrency,
  formatHours,
  formatBytes,
  isValidPunch,
  isEmployeeOnline,
  getInitials,
  resolveAvatarUrl,
  computeRecordHoursSplit,
  computeDelta,
  groupPendingCalendarRequests,
  getLogCategory,
} from './dashboardUtils';
import CustomWeekPicker from '../../components/common/CustomWeekPicker';
import {
  KpiMetricBar,
  PrimaryTrendChart,
  DistributionDonut,
  LeaveBreakdownChart,
  ActivityPulseChart,
} from './DashboardCharts';
import EmployeeDashboardView from './EmployeeDashboardView';
import './DtrDashboardPage.css';

const TIMEFRAMES = [
  { id: '1d', label: 'Today', compareText: 'vs. prev day' },
  { id: '7d', label: 'Last 7 Days', compareText: 'vs. prev 7d' },
  { id: '14d', label: 'Last 14 Days', compareText: 'vs. prev 14d' },
  { id: '30d', label: 'Last 30 Days', compareText: 'vs. prev 30d' },
  { id: 'month', label: 'Month to Date', compareText: 'vs. prev MTD' },
  { id: '90d', label: 'Last 90 Days', compareText: 'vs. prev 90d' },
];

const PICKER_MODES = [
  { id: 'day', label: 'Specific Day' },
  { id: 'week', label: 'Specific Week' },
  { id: 'month', label: 'Specific Month' },
  { id: 'custom', label: 'Custom Range' },
];

const WORKFORCE_FILTERS = [
  { id: 'all', label: 'All Staff' },
  { id: 'Timed', label: 'Timed' },
  { id: 'Fixed', label: 'Fixed' },
];

const DtrDashboardPage = () => {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user')) || {};
    } catch {
      return {};
    }
  }, []);
  const isAdmin = user?.role === 'admin';
  const { notifications, unreadCount, addNotification, markAllAsRead } = useNotification();

  // Raw data states
  const [records, setRecords] = useState([]);
  const [overtimeEntries, setOvertimeEntries] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [calendarEvents, setCalendarEvents] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [systemLogs, setSystemLogs] = useState([]);
  const [sentEmails, setSentEmails] = useState([]);
  const [chatConversations, setChatConversations] = useState([]);
  const [govIds, setGovIds] = useState([]);
  const [emailStorage, setEmailStorage] = useState({
    total_emails: 0,
    total_attachments: 0,
    total_bytes: 0,
  });

  // UI & filter states
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [todayUS, setTodayUS] = useState(() => getUSDateStr());
  const [filterMode, setFilterMode] = useState('preset'); // 'preset' | 'day' | 'week' | 'month' | 'custom'
  const [timeframe, setTimeframe] = useState('14d');
  const [selectedDate, setSelectedDate] = useState(() => getUSDateStr());
  const [selectedWeek, setSelectedWeek] = useState(() => getDefaultWeekStart(getUSDateStr()));
  const [selectedMonth, setSelectedMonth] = useState(() => getUSDateStr().slice(0, 7));
  const [customStart, setCustomStart] = useState(() => shiftDateStr(getUSDateStr(), -13));
  const [customEnd, setCustomEnd] = useState(() => getUSDateStr());
  const [dateMenuOpen, setDateMenuOpen] = useState(false);
  const dateMenuRef = useRef(null);
  const [workforceFilter, setWorkforceFilter] = useState('all');
  const [primaryChartMode, setPrimaryChartMode] = useState('hours');
  const [donutMode, setDonutMode] = useState('status');
  const [rosterTab, setRosterTab] = useState('live');
  const [auditTab, setAuditTab] = useState('logs');
  const [leaderboardSearch, setLeaderboardSearch] = useState('');
  const [leaderboardSort, setLeaderboardSort] = useState('hours');
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [selectedEmail, setSelectedEmail] = useState(null);
  const [emailDetailLoading, setEmailDetailLoading] = useState(false);
  const [approvalBusyId, setApprovalBusyId] = useState(null);

  const fetchDashboardData = useCallback(
    async (silent = false) => {
      if (!user?.id) {
        setLoading(false);
        return;
      }
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const requests = [
          axios.get(
            isAdmin
              ? `${API_BASE}/dtr.php?action=get_records`
              : `${API_BASE}/dtr.php?action=get_records&user_id=${user.id}`
          ),
          axios.get(
            isAdmin
              ? `${API_BASE}/dtr.php?action=get_overtime`
              : `${API_BASE}/dtr.php?action=get_overtime&user_id=${user.id}`
          ),
          axios.get(`${API_BASE}/employees.php?action=list`),
          axios.get(
            `${API_BASE}/leaves.php?action=requests&role=${isAdmin ? 'admin' : 'user'}&user_id=${user.id}&source=tracker`
          ),
          axios.get(`${API_BASE}/calendar.php?role=${isAdmin ? 'admin' : 'user'}&user_id=${user.id}`),
          axios.get(`${API_BASE}/holidays.php`),
          isAdmin
            ? axios.get(`${API_BASE}/logs.php`)
            : Promise.resolve({ data: { status: 'success', data: [] } }),
          isAdmin
            ? axios.get(`${API_BASE}/sent_emails.php?action=list`)
            : Promise.resolve({ data: { status: 'success', data: [] } }),
          !isAdmin
            ? axios.post(`${API_BASE}/chat.php`, { action: 'get_conversations', user_id: user.id })
            : Promise.resolve({ data: { status: 'success', data: [] } }),
          !isAdmin
            ? axios.get(`${API_BASE}/government_ids.php?user_id=${user.id}`)
            : Promise.resolve({ data: { status: 'success', data: [] } }),
        ];

        const [
          dtrRes,
          otRes,
          empRes,
          leaveRes,
          calRes,
          holRes,
          logsRes,
          emailRes,
          chatRes,
          govRes,
        ] = await Promise.allSettled(requests);

        if (dtrRes.status === 'fulfilled') {
          const parsed = safeParseJson(dtrRes.value.data);
          if (parsed?.status === 'success' && Array.isArray(parsed.data)) {
            setRecords(parsed.data);
          }
        }
        if (otRes.status === 'fulfilled') {
          const parsed = safeParseJson(otRes.value.data);
          if (parsed?.status === 'success' && Array.isArray(parsed.data)) {
            setOvertimeEntries(parsed.data);
          }
        }
        if (empRes.status === 'fulfilled') {
          const parsed = safeParseJson(empRes.value.data);
          if (parsed?.status === 'success' && Array.isArray(parsed.data)) {
            setEmployees(parsed.data);
          }
        }
        if (leaveRes.status === 'fulfilled') {
          const parsed = safeParseJson(leaveRes.value.data);
          if (parsed?.status === 'success' && Array.isArray(parsed.data)) {
            setLeaveRequests(parsed.data);
          }
        }
        if (calRes.status === 'fulfilled') {
          const parsed = safeParseJson(calRes.value.data);
          if (parsed?.status === 'success' && Array.isArray(parsed.data)) {
            setCalendarEvents(parsed.data);
          }
        }
        if (holRes.status === 'fulfilled') {
          const parsed = safeParseJson(holRes.value.data);
          if (parsed?.status === 'success' && Array.isArray(parsed.data)) {
            setHolidays(parsed.data);
          }
        }
        if (logsRes.status === 'fulfilled') {
          const parsed = safeParseJson(logsRes.value.data);
          if (parsed?.status === 'success' && Array.isArray(parsed.data)) {
            setSystemLogs(parsed.data);
          }
        }
        if (emailRes.status === 'fulfilled') {
          const parsed = safeParseJson(emailRes.value.data);
          if (parsed?.status === 'success') {
            setSentEmails(Array.isArray(parsed.data) ? parsed.data : []);
            if (parsed.storage_info) {
              setEmailStorage(parsed.storage_info);
            }
          }
        }
        if (chatRes?.status === 'fulfilled') {
          const parsed = safeParseJson(chatRes.value.data);
          if (parsed?.status === 'success' && Array.isArray(parsed.data)) {
            setChatConversations(parsed.data);
          }
        }
        if (govRes?.status === 'fulfilled') {
          const parsed = safeParseJson(govRes.value.data);
          if (parsed?.status === 'success' && Array.isArray(parsed.data)) {
            setGovIds(parsed.data);
          }
        }

        setTodayUS(getUSDateStr());
        setLastSyncedAt(new Date());
      } catch (err) {
        console.error('Dashboard telemetry load error:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isAdmin, user]
  );

  useEffect(() => {
    fetchDashboardData(false);
    const timer = setInterval(() => {
      fetchDashboardData(true);
    }, 60000);
    return () => clearInterval(timer);
  }, [fetchDashboardData]);

  // Immediately refresh dashboard telemetry when an email is sent from FloatingEmail
  useEffect(() => {
    const handleEmailCreated = () => {
      fetchDashboardData(true);
    };
    window.addEventListener('sentEmailCreated', handleEmailCreated);
    return () => window.removeEventListener('sentEmailCreated', handleEmailCreated);
  }, [fetchDashboardData]);

  // Close open inspection drawers on Escape
  useEffect(() => {
    if (!selectedEmployee && !selectedEmail) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSelectedEmployee(null);
        setSelectedEmail(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedEmployee, selectedEmail]);

  // Close date filter dropdown on outside click or Escape
  useEffect(() => {
    if (!dateMenuOpen) return;
    const handleOutside = (e) => {
      if (dateMenuRef.current && !dateMenuRef.current.contains(e.target)) {
        setDateMenuOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setDateMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [dateMenuOpen]);

  // Date window bounds
  const bounds = useMemo(
    () =>
      getFilterRangeBounds(
        {
          mode: filterMode,
          timeframe,
          selectedDate,
          selectedWeek,
          selectedMonth,
          customStart,
          customEnd,
        },
        todayUS
      ),
    [filterMode, timeframe, selectedDate, selectedWeek, selectedMonth, customStart, customEnd, todayUS]
  );

  // Filtered employees by Timed / Fixed (strictly scoped to current employee when !isAdmin)
  const currentUserProfile = useMemo(() => {
    const fresh = employees.find((e) => String(e.id) === String(user?.id));
    return fresh ? { ...user, ...fresh } : user;
  }, [employees, user]);

  const scopedEmployees = useMemo(() => {
    if (!isAdmin) {
      return currentUserProfile?.id ? [currentUserProfile] : [];
    }
    return employees.filter((emp) => {
      if (workforceFilter === 'all') return true;
      return (emp.employee_type || 'Timed') === workforceFilter;
    });
  }, [employees, workforceFilter, isAdmin, currentUserProfile]);

  const scopedUserIds = useMemo(
    () => new Set(scopedEmployees.map((e) => String(e.id))),
    [scopedEmployees]
  );

  const employeeMap = useMemo(() => {
    const map = new Map();
    employees.forEach((emp) => map.set(String(emp.id), emp));
    return map;
  }, [employees]);

  // Filter attendance records by workforce type
  const typeFilteredRecords = useMemo(() => {
    if (workforceFilter === 'all') return records;
    return records.filter((r) => {
      const empType = r.employee_type || employeeMap.get(String(r.user_id))?.employee_type || 'Timed';
      return empType === workforceFilter;
    });
  }, [records, workforceFilter, employeeMap]);

  const currentPeriodRecords = useMemo(
    () => typeFilteredRecords.filter((r) => r.date >= bounds.start && r.date <= bounds.end),
    [typeFilteredRecords, bounds]
  );

  const previousPeriodRecords = useMemo(
    () => typeFilteredRecords.filter((r) => r.date >= bounds.prevStart && r.date <= bounds.prevEnd),
    [typeFilteredRecords, bounds]
  );

  // Manual overtime adjustments within current & previous windows
  const periodManualOtTotal = useMemo(
    () =>
      computeManualOtForRange(overtimeEntries, bounds.start, bounds.end, {
        isMonthScoped: bounds.isMonthScoped,
        workforceFilter,
        scopedUserIds,
      }),
    [overtimeEntries, bounds, workforceFilter, scopedUserIds]
  );

  const prevManualOtTotal = useMemo(
    () =>
      computeManualOtForRange(overtimeEntries, bounds.prevStart, bounds.prevEnd, {
        isMonthScoped: bounds.isMonthScoped,
        workforceFilter,
        scopedUserIds,
      }),
    [overtimeEntries, bounds, workforceFilter, scopedUserIds]
  );

  // Daily aggregated time-series for charts & sparklines
  const dailySeries = useMemo(() => {
    const byDate = new Map();
    bounds.days.forEach((d) => {
      byDate.set(d, {
        date: d,
        regularHours: 0,
        overtimeHours: 0,
        totalHours: 0,
        payroll: 0,
        presentCount: 0,
        leaveCount: 0,
        missingCount: 0,
        absentCount: 0,
        holidayCount: 0,
        headcount: 0,
        attendanceRate: 0,
      });
    });

    currentPeriodRecords.forEach((rec) => {
      const bucket = byDate.get(rec.date);
      if (!bucket) return;
      const { total, regular, overtime } = computeRecordHoursSplit(rec);
      bucket.regularHours = Math.round((bucket.regularHours + regular) * 100) / 100;
      bucket.overtimeHours = Math.round((bucket.overtimeHours + overtime) * 100) / 100;
      bucket.totalHours = Math.round((bucket.totalHours + total) * 100) / 100;
      bucket.payroll = Math.round((bucket.payroll + (Number(rec.earnings) || 0)) * 100) / 100;

      const status = rec.status || 'Present';
      if (status === 'Present') {
        bucket.presentCount += 1;
        bucket.headcount += 1;
      } else if (status === 'Missing Timeout') {
        bucket.missingCount += 1;
        bucket.headcount += 1;
      } else if (status === 'Leave') {
        bucket.leaveCount += 1;
      } else if (status === 'Absent') {
        bucket.absentCount += 1;
      } else if (status === 'Holiday') {
        bucket.holidayCount += 1;
      }
    });

    byDate.forEach((bucket) => {
      const denom = bucket.presentCount + bucket.missingCount + bucket.absentCount;
      bucket.attendanceRate = denom > 0 ? Math.round(((bucket.presentCount + bucket.missingCount) / denom) * 100) : 0;
    });

    return Array.from(byDate.values());
  }, [bounds.days, currentPeriodRecords]);

  // Pending approvals (leaves + calendar events)
  const pendingQueue = useMemo(() => {
    const calPending = groupPendingCalendarRequests(calendarEvents);
    const lvPending = leaveRequests
      .filter((lr) => lr.status === 'pending')
      .map((lr) => ({
        isLeave: true,
        id: lr.id,
        event_ids: [lr.id],
        user_id: lr.user_id,
        user_name: lr.user_name || employeeMap.get(String(lr.user_id))?.full_name || 'Employee',
        start_date: lr.start_date,
        end_date: lr.end_date,
        event_type: 'Leave',
        title: lr.leave_type,
        description: lr.reason,
        created_at: lr.created_at,
        total_days: lr.total_days,
      }));

    return [...calPending, ...lvPending].sort((a, b) => {
      const tA = new Date(a.created_at || a.start_date).getTime();
      const tB = new Date(b.created_at || b.start_date).getTime();
      return tB - tA;
    });
  }, [calendarEvents, leaveRequests, employeeMap]);

  // Executive KPI summaries + period-over-period comparisons
  const kpiSummary = useMemo(() => {
    const activeStaff = scopedEmployees.filter((e) => Number(e.is_active ?? 1) === 1);
    const nonAdminActive = activeStaff.filter((e) => e.role !== 'admin');
    const workforceDenominator = nonAdminActive.length || activeStaff.length || 1;

    const todayRecords = typeFilteredRecords.filter((r) => r.date === todayUS);
    const todayPresentOrActive = todayRecords.filter(
      (r) => r.status === 'Present' || isValidPunch(r.am_in) || isValidPunch(r.pm_in)
    );
    const liveOnShiftNow = todayRecords.filter(
      (r) =>
        (isValidPunch(r.am_in) && !isValidPunch(r.pm_out)) ||
        (isValidPunch(r.pm_in) && !isValidPunch(r.pm_out))
    );
    const onlineUsersCount = scopedEmployees.filter((e) => isEmployeeOnline(e.last_active)).length;

    const sumMetrics = (recs) => {
      let hours = 0;
      let reg = 0;
      let ot = 0;
      let payroll = 0;
      let present = 0;
      let missing = 0;
      let absent = 0;
      let leave = 0;

      recs.forEach((r) => {
        const split = computeRecordHoursSplit(r);
        hours += split.total;
        reg += split.regular;
        ot += split.overtime;
        payroll += Number(r.earnings) || 0;
        if (r.status === 'Present') present += 1;
        else if (r.status === 'Missing Timeout') missing += 1;
        else if (r.status === 'Absent') absent += 1;
        else if (r.status === 'Leave') leave += 1;
      });

      const rateDenom = present + missing + absent;
      const attendanceRate = rateDenom > 0 ? ((present + missing) / rateDenom) * 100 : 100;
      return { hours, reg, ot, payroll, present, missing, absent, leave, attendanceRate };
    };

    const curr = sumMetrics(currentPeriodRecords);
    const prev = sumMetrics(previousPeriodRecords);

    const totalPayrollWithOt = curr.payroll + periodManualOtTotal;
    const prevPayrollWithOt = prev.payroll + prevManualOtTotal;
    const avgEffectiveRate = curr.hours > 0 ? totalPayrollWithOt / curr.hours : 0;

    return {
      workforceTotal: scopedEmployees.length,
      activeHeadcount: activeStaff.length,
      workforceDenominator,
      todayClockedIn: todayPresentOrActive.length,
      liveOnShiftNow: liveOnShiftNow.length,
      onlineUsersCount,
      attendanceRate: Math.round(curr.attendanceRate * 10) / 10,
      attendanceDelta: computeDelta(curr.attendanceRate, prev.attendanceRate),
      totalHours: curr.hours,
      regularHours: curr.reg,
      overtimeHours: curr.ot,
      hoursDelta: computeDelta(curr.hours, prev.hours),
      otSharePct: curr.hours > 0 ? Math.round((curr.ot / curr.hours) * 1000) / 10 : 0,
      totalPayroll: totalPayrollWithOt,
      basePayroll: curr.payroll,
      manualOt: periodManualOtTotal,
      avgEffectiveRate,
      payrollDelta: computeDelta(totalPayrollWithOt, prevPayrollWithOt),
      missingTimeouts: curr.missing,
      absentCount: curr.absent,
      leaveCount: curr.leave,
      presentCount: curr.present,
      pendingApprovals: pendingQueue.length,
      pendingLeaves: pendingQueue.filter((q) => q.isLeave).length,
      pendingSchedules: pendingQueue.filter((q) => !q.isLeave).length,
    };
  }, [
    scopedEmployees,
    typeFilteredRecords,
    currentPeriodRecords,
    previousPeriodRecords,
    periodManualOtTotal,
    prevManualOtTotal,
    pendingQueue,
    todayUS,
  ]);

  // Donut distribution datasets
  const donutData = useMemo(() => {
    if (donutMode === 'status') {
      const counts = {
        Present: 0,
        Leave: 0,
        'Missing Timeout': 0,
        Absent: 0,
        Holiday: 0,
      };
      currentPeriodRecords.forEach((r) => {
        const key = counts[r.status] !== undefined ? r.status : 'Present';
        counts[key] += 1;
      });
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      return {
        centerLabel: 'Records',
        centerValue: total,
        items: Object.entries(counts).map(([name, value]) => ({
          name,
          value,
          pct: total > 0 ? Math.round((value / total) * 100) : 0,
          color: STATUS_COLORS[name] || '#64748b',
        })),
      };
    }

    const timed = scopedEmployees.filter((e) => (e.employee_type || 'Timed') === 'Timed').length;
    const fixed = scopedEmployees.filter((e) => e.employee_type === 'Fixed').length;
    const inactive = scopedEmployees.filter((e) => Number(e.is_active ?? 1) === 0).length;
    const total = scopedEmployees.length;
    return {
      centerLabel: 'Employees',
      centerValue: total,
      items: [
        {
          name: 'Timed (Hourly)',
          value: timed,
          pct: total > 0 ? Math.round((timed / total) * 100) : 0,
          color: '#3b82f6',
        },
        {
          name: 'Fixed (Salaried)',
          value: fixed,
          pct: total > 0 ? Math.round((fixed / total) * 100) : 0,
          color: '#8b5cf6',
        },
        {
          name: 'Inactive',
          value: inactive,
          pct: total > 0 ? Math.round((inactive / total) * 100) : 0,
          color: '#64748b',
        },
      ],
    };
  }, [donutMode, currentPeriodRecords, scopedEmployees]);

  // Leave intelligence & credits pool (scoped to current year to match Leave Management)
  const leaveAnalytics = useMemo(() => {
    const currentYearStr = (todayUS || '').slice(0, 4) || String(new Date().getFullYear());
    const byType = new Map();
    let approvedDays = 0;
    let pendingDays = 0;

    leaveRequests.forEach((req) => {
      if (workforceFilter !== 'all' && !scopedUserIds.has(String(req.user_id))) return;
      if (!String(req.start_date || '').startsWith(currentYearStr)) return;
      const t = req.leave_type || 'Other';
      if (!byType.has(t)) {
        byType.set(t, { type: t, approved: 0, pending: 0, rejected: 0 });
      }
      const entry = byType.get(t);
      const days = Number(req.total_days) || 1;
      if (req.status === 'approved') {
        entry.approved += 1;
        approvedDays += days;
      } else if (req.status === 'pending') {
        entry.pending += 1;
        pendingDays += days;
      } else {
        entry.rejected += 1;
      }
    });

    const totalCreditsAllocated = scopedEmployees.reduce(
      (sum, e) => sum + (Number(e.leave_credits) || 0),
      0
    );
    const creditsRemaining = Math.max(0, totalCreditsAllocated - approvedDays);
    const utilizationPct =
      totalCreditsAllocated > 0
        ? Math.min(100, Math.round((approvedDays / totalCreditsAllocated) * 100))
        : 0;

    const upcomingHolidays = holidays
      .filter((h) => h.holiday_date >= todayUS)
      .sort((a, b) => a.holiday_date.localeCompare(b.holiday_date))
      .slice(0, 4);

    return {
      chartData: Array.from(byType.values()).sort(
        (a, b) => b.approved + b.pending - (a.approved + a.pending)
      ),
      totalCreditsAllocated,
      approvedDays,
      pendingDays,
      creditsRemaining,
      utilizationPct,
      upcomingHolidays,
    };
  }, [leaveRequests, scopedEmployees, holidays, todayUS, workforceFilter, scopedUserIds]);

  // Employee Hours & Utilization Leaderboard
  const employeeLeaderboard = useMemo(() => {
    const stats = new Map();

    scopedEmployees.forEach((emp) => {
      stats.set(String(emp.id), {
        user_id: emp.id,
        full_name: emp.full_name || emp.username || 'Employee',
        role: emp.role || 'user',
        employee_type: emp.employee_type || 'Timed',
        profile_picture: emp.profile_picture,
        last_active: emp.last_active,
        leave_credits: Number(emp.leave_credits) || 0,
        hourly_rate: Number(emp.hourly_rate) || 0,
        weekly_rate: Number(emp.weekly_rate) || 0,
        regularHours: 0,
        overtimeHours: 0,
        totalHours: 0,
        earnings: 0,
        presentDays: 0,
        missingCount: 0,
        absentCount: 0,
        isLiveNow: false,
      });
    });

    currentPeriodRecords.forEach((rec) => {
      const uid = String(rec.user_id);
      if (!stats.has(uid)) {
        stats.set(uid, {
          user_id: rec.user_id,
          full_name: rec.full_name || 'Employee',
          role: 'user',
          employee_type: rec.employee_type || 'Timed',
          profile_picture: null,
          last_active: null,
          leave_credits: 0,
          hourly_rate: Number(rec.hourly_rate) || 0,
          weekly_rate: Number(rec.weekly_rate) || 0,
          regularHours: 0,
          overtimeHours: 0,
          totalHours: 0,
          earnings: 0,
          presentDays: 0,
          missingCount: 0,
          absentCount: 0,
          isLiveNow: false,
        });
      }
      const row = stats.get(uid);
      const split = computeRecordHoursSplit(rec);
      row.regularHours += split.regular;
      row.overtimeHours += split.overtime;
      row.totalHours += split.total;
      row.earnings += Number(rec.earnings) || 0;
      if (rec.status === 'Present') row.presentDays += 1;
      if (rec.status === 'Missing Timeout') row.missingCount += 1;
      if (rec.status === 'Absent') row.absentCount += 1;
    });

    // Check who is live today
    typeFilteredRecords
      .filter((r) => r.date === todayUS)
      .forEach((r) => {
        const row = stats.get(String(r.user_id));
        if (
          row &&
          ((isValidPunch(r.am_in) && !isValidPunch(r.pm_out)) ||
            (isValidPunch(r.pm_in) && !isValidPunch(r.pm_out)))
        ) {
          row.isLiveNow = true;
        }
      });

    let list = Array.from(stats.values());
    if (leaderboardSearch.trim()) {
      const q = leaderboardSearch.trim().toLowerCase();
      list = list.filter((item) => item.full_name.toLowerCase().includes(q));
    }

    list.sort((a, b) => {
      if (leaderboardSort === 'overtime') return b.overtimeHours - a.overtimeHours;
      if (leaderboardSort === 'earnings') return b.earnings - a.earnings;
      return b.totalHours - a.totalHours;
    });

    const maxHours = Math.max(1, ...list.map((i) => i.totalHours));
    const byId = new Map(list.map((item) => [String(item.user_id), item]));
    return {
      items: list.slice(0, 8),
      totalCount: list.length,
      byId,
      maxHours,
    };
  }, [
    scopedEmployees,
    currentPeriodRecords,
    typeFilteredRecords,
    todayUS,
    leaderboardSearch,
    leaderboardSort,
  ]);

  // Live Shift Roster & Exceptions
  const todayRoster = useMemo(() => {
    return typeFilteredRecords
      .filter((r) => r.date === todayUS)
      .sort((a, b) => {
        const aLive = !isValidPunch(a.pm_out) && (isValidPunch(a.am_in) || isValidPunch(a.pm_in));
        const bLive = !isValidPunch(b.pm_out) && (isValidPunch(b.am_in) || isValidPunch(b.pm_in));
        if (aLive !== bLive) return aLive ? -1 : 1;
        return (a.full_name || '').localeCompare(b.full_name || '');
      });
  }, [typeFilteredRecords, todayUS]);

  const dtrExceptions = useMemo(() => {
    return currentPeriodRecords
      .filter((r) => r.status === 'Missing Timeout' || r.status === 'Absent')
      .slice(0, 10);
  }, [currentPeriodRecords]);

  // System logs 7-day activity volume
  const logActivitySeries = useMemo(() => {
    const last7 = getDateRangeBounds('7d', todayUS).days;
    const map = new Map(
      last7.map((d) => [d, { date: d, label: formatShortDate(d).split(' ')[1] || d.slice(8), count: 0 }])
    );
    systemLogs.forEach((log) => {
      const d = String(log.created_at || '').slice(0, 10);
      if (map.has(d)) {
        map.get(d).count += 1;
      }
    });
    return Array.from(map.values());
  }, [systemLogs, todayUS]);

  // Outbound emails 7-day activity volume
  const emailActivitySeries = useMemo(() => {
    const last7 = getDateRangeBounds('7d', todayUS).days;
    const map = new Map(
      last7.map((d) => [d, { date: d, label: formatShortDate(d).split(' ')[1] || d.slice(8), count: 0 }])
    );
    sentEmails.forEach((mail) => {
      const d = String(mail.created_at || '').slice(0, 10);
      if (map.has(d)) {
        map.get(d).count += 1;
      }
    });
    return Array.from(map.values());
  }, [sentEmails, todayUS]);

  const handleInspectUser = useCallback(
    (userId) => {
      const match = employeeLeaderboard.byId.get(String(userId));
      if (match) {
        setSelectedEmail(null);
        setSelectedEmployee(match);
      }
    },
    [employeeLeaderboard.byId]
  );

  const handleInspectEmail = useCallback(async (mail) => {
    setSelectedEmployee(null);
    setSelectedEmail(mail);
    setEmailDetailLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/sent_emails.php?action=detail&id=${mail.id}`);
      const parsed = safeParseJson(res.data);
      if (parsed?.status === 'success' && parsed.data) {
        setSelectedEmail(parsed.data);
      }
    } catch (err) {
      console.error('Failed to load sent email preview:', err);
    } finally {
      setEmailDetailLoading(false);
    }
  }, []);

  const getEmailDownloadUrl = (id, type, inline = false) => {
    const base = `${API_BASE}/sent_emails.php?action=download&id=${id}&type=${type}`;
    return inline ? `${base}&inline=1` : base;
  };

  const renderEmailPreviewHtml = (html) => {
    if (!html) {
      return '<p style="font-family: sans-serif; padding: 20px; color: #64748b;">No stored HTML body available.</p>';
    }
    const logoUrl = `${window.location.origin}/img/logo.jpg`;
    return html.replace(/cid:worktrack_logo/g, logoUrl);
  };

  // Inline approval handler for Admin
  const handleQuickApproval = async (req, status) => {
    if (!isAdmin) return;
    const key = `${req.isLeave ? 'lv' : 'cal'}-${req.id}`;
    setApprovalBusyId(key);
    try {
      if (req.isLeave) {
        const res = await axios.put(`${API_BASE}/leaves.php`, {
          action: 'update_status',
          id: req.id,
          status,
          admin_remarks: '',
          user_id: req.user_id,
          leave_type: req.title,
          total_days: req.total_days,
          start_date: req.start_date,
        });
        if (res.data?.status !== 'success') {
          addNotification({ type: 'error', message: res.data?.message || 'Failed to update approval status.' });
          return;
        }
      } else {
        const results = await Promise.all(
          req.event_ids.map((id) =>
            axios.put(`${API_BASE}/calendar.php`, {
              id,
              status,
              admin_id: user.id,
              approved_by_name: user.full_name,
            })
          )
        );
        const failed = results.find((r) => r.data?.status !== 'success');
        if (failed) {
          addNotification({ type: 'error', message: failed.data?.message || 'Failed to update approval status.' });
          await fetchDashboardData(true);
          return;
        }
      }
      addNotification({
        type: 'success',
        message: `${req.user_name}'s request was ${status}.`,
      });
      await fetchDashboardData(true);
    } catch (err) {
      console.error('Failed to process approval:', err);
      addNotification({ type: 'error', message: 'Failed to update approval status.' });
    } finally {
      setApprovalBusyId(null);
    }
  };

  // Selected employee modal telemetry
  const selectedEmployeeDetails = useMemo(() => {
    if (!selectedEmployee) return null;
    const empRecords = records
      .filter((r) => String(r.user_id) === String(selectedEmployee.user_id))
      .slice(0, 10);
    const currentYearStr = (todayUS || '').slice(0, 4) || String(new Date().getFullYear());
    const empLeaves = leaveRequests.filter(
      (l) => String(l.user_id) === String(selectedEmployee.user_id)
    );
    const usedLeaves = empLeaves
      .filter((l) => l.status === 'approved' && String(l.start_date || '').startsWith(currentYearStr))
      .reduce((acc, l) => acc + (Number(l.total_days) || 0), 0);
    return {
      records: empRecords,
      leaves: empLeaves.slice(0, 4),
      usedLeaves,
      remainingLeaves: Math.max(0, (selectedEmployee.leave_credits || 0) - usedLeaves),
    };
  }, [selectedEmployee, records, leaveRequests, todayUS]);

  const peakDay = useMemo(() => {
    return dailySeries.reduce(
      (best, cur) => (cur.totalHours > best.totalHours ? cur : best),
      { date: '', totalHours: 0 }
    );
  }, [dailySeries]);

  const activeCompareText = useMemo(() => {
    if (filterMode === 'preset') {
      return (TIMEFRAMES.find((tf) => tf.id === timeframe) || TIMEFRAMES[2]).compareText;
    }
    return bounds.compareText || 'vs. prev period';
  }, [filterMode, timeframe, bounds.compareText]);

  const activeFilterLabel = useMemo(() => {
    if (filterMode === 'preset') {
      return (TIMEFRAMES.find((tf) => tf.id === timeframe) || TIMEFRAMES[2]).label;
    }
    return (PICKER_MODES.find((pm) => pm.id === filterMode) || PICKER_MODES[0]).label;
  }, [filterMode, timeframe]);

  const handleSelectDateOption = (val) => {
    setDateMenuOpen(false);
    if (val.startsWith('preset:')) {
      setFilterMode('preset');
      setTimeframe(val.slice(7));
      return;
    }
    setFilterMode(val);
    if (val === 'day' && !selectedDate) {
      setSelectedDate(todayUS);
    } else if (val === 'week' && !selectedWeek) {
      setSelectedWeek(getDefaultWeekStart(todayUS));
    } else if (val === 'month' && !selectedMonth) {
      setSelectedMonth(todayUS.slice(0, 7));
    } else if (val === 'custom' && (!customStart || !customEnd)) {
      setCustomStart(shiftDateStr(todayUS, -13));
      setCustomEnd(todayUS);
    }
  };

  const renderDeltaBadge = (delta, compareText) => {
    if (!delta) return null;
    const cls =
      delta.direction === 'up'
        ? 'delta-up'
        : delta.direction === 'down'
          ? 'delta-down'
          : 'delta-neutral';
    return (
      <span className="kpi-delta-group">
        <span className={`kpi-delta-pill ${cls}`}>
          {delta.direction === 'up' && <ArrowUpRight size={12} />}
          {delta.direction === 'down' && <ArrowDownRight size={12} />}
          {delta.label}
        </span>
        {compareText && <span className="kpi-delta-context">{compareText}</span>}
      </span>
    );
  };

  const employeeGreeting = useMemo(() => {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hour: 'numeric',
      hour12: false,
    }).format(new Date());
    const h = parseInt(hourStr, 10);
    const salutation = !Number.isNaN(h) && h < 12 ? 'Good morning' : !Number.isNaN(h) && h < 18 ? 'Good afternoon' : 'Good evening';
    const displayName = (currentUserProfile?.full_name || user?.username || 'Team Member').trim();
    return `${salutation}, ${displayName}`;
  }, [currentUserProfile?.full_name, user?.username]);

  return (
    <div className="dtr-dashboard">
      {/* Top Command Control Bar */}
      <section className="dash-toolbar">
        <div className="dash-title-block">
          <h1 className="dash-heading">
            {isAdmin ? 'Dashboard Overview' : employeeGreeting}
          </h1>
        </div>

        <div className="dash-controls-cluster">
          {lastSyncedAt && (
            <span className="sync-meta">
              Synced {lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}

          <div className="dash-date-filter-wrap">
            <div className="dash-date-dropdown" ref={dateMenuRef}>
              <button
                type="button"
                className={`dash-date-trigger ${dateMenuOpen ? 'open' : ''}`}
                onClick={() => setDateMenuOpen((prev) => !prev)}
                aria-haspopup="listbox"
                aria-expanded={dateMenuOpen}
                aria-label="Time and date filter"
              >
                <CalendarIcon size={14} className="dash-select-icon" />
                <span className="dash-date-trigger-label">{activeFilterLabel}</span>
                <ChevronDown size={14} className={`dash-select-chevron ${dateMenuOpen ? 'rotated' : ''}`} />
              </button>

              {dateMenuOpen && (
                <div className="dash-date-menu" role="listbox" aria-label="Time and date options">
                  <div className="dash-date-menu-group">Quick Presets</div>
                  {TIMEFRAMES.map((tf) => {
                    const isSelected = filterMode === 'preset' && timeframe === tf.id;
                    return (
                      <button
                        key={tf.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`dash-date-option ${isSelected ? 'active' : ''}`}
                        onClick={() => handleSelectDateOption(`preset:${tf.id}`)}
                      >
                        <span>{tf.label}</span>
                        {isSelected && <Check size={13} />}
                      </button>
                    );
                  })}

                  <div className="dash-date-menu-divider" />
                  <div className="dash-date-menu-group">Pick Date / Period</div>
                  {PICKER_MODES.map((pm) => {
                    const isSelected = filterMode === pm.id;
                    return (
                      <button
                        key={pm.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`dash-date-option ${isSelected ? 'active' : ''}`}
                        onClick={() => handleSelectDateOption(pm.id)}
                      >
                        <span>{pm.label}</span>
                        {isSelected && <Check size={13} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {filterMode === 'day' && (
              <input
                type="date"
                className="dash-date-input"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                aria-label="Select specific day"
              />
            )}

            {filterMode === 'week' && (
              <div className="dash-week-picker-wrap">
                <CustomWeekPicker value={selectedWeek} onChange={setSelectedWeek} />
              </div>
            )}

            {filterMode === 'month' && (
              <input
                type="month"
                className="dash-date-input"
                value={selectedMonth}
                onChange={(e) => {
                  if (e.target.value) setSelectedMonth(e.target.value);
                }}
                aria-label="Select specific month"
              />
            )}

            {filterMode === 'custom' && (
              <div className="dash-custom-range">
                <input
                  type="date"
                  className="dash-date-input"
                  value={customStart}
                  max={customEnd}
                  onChange={(e) => {
                    if (e.target.value) setCustomStart(e.target.value);
                  }}
                  aria-label="Custom start date"
                />
                <span className="dash-range-sep">–</span>
                <input
                  type="date"
                  className="dash-date-input"
                  value={customEnd}
                  min={customStart}
                  onChange={(e) => {
                    if (e.target.value) setCustomEnd(e.target.value);
                  }}
                  aria-label="Custom end date"
                />
              </div>
            )}
          </div>

          {isAdmin && (
            <div className="segmented-control" role="group" aria-label="Workforce type">
              {WORKFORCE_FILTERS.map((wf) => (
                <button
                  key={wf.id}
                  type="button"
                  className={`seg-btn ${workforceFilter === wf.id ? 'active' : ''}`}
                  onClick={() => setWorkforceFilter(wf.id)}
                >
                  {wf.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className={`dash-refresh-btn ${refreshing ? 'spinning' : ''}`}
            onClick={() => fetchDashboardData(true)}
            disabled={refreshing}
            title="Refresh dashboard telemetry"
          >
            <RefreshCw size={15} />
            <span>{refreshing ? 'Syncing' : 'Refresh'}</span>
          </button>
        </div>
      </section>

      {loading ? (
        <div className="dash-skeleton-grid">
          <div className="skeleton-row-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="dash-card skeleton-card" />
            ))}
          </div>
          <div className="skeleton-row-2">
            <div className="dash-card skeleton-tall" />
            <div className="dash-card skeleton-tall" />
          </div>
        </div>
      ) : !isAdmin ? (
        <EmployeeDashboardView
          userProfile={currentUserProfile}
          todayUS={todayUS}
          bounds={bounds}
          records={records}
          dailySeries={dailySeries}
          kpiSummary={kpiSummary}
          donutData={donutData}
          leaveAnalytics={leaveAnalytics}
          leaveRequests={leaveRequests}
          calendarEvents={calendarEvents}
          holidays={holidays}
          directoryUsers={employees}
          conversations={chatConversations}
          govIds={govIds}
          notifications={notifications}
          unreadCount={unreadCount}
          markAllAsRead={markAllAsRead}
          renderDeltaBadge={renderDeltaBadge}
          activeCompareText={activeCompareText}
          peakDay={peakDay}
        />
      ) : (
        <>
          {/* Row 1: Executive KPI Bento Strip */}
          <section className="kpi-bento-grid">
            <article className="dash-card kpi-card">
              <div className="kpi-card-top">
                <div className="kpi-label-group">
                  <span className="kpi-icon-badge tone-emerald">
                    <Users size={15} />
                  </span>
                  <span className="kpi-label">Attendance Rate</span>
                </div>
                {renderDeltaBadge(kpiSummary.attendanceDelta, activeCompareText)}
              </div>
              <div className="kpi-value-row">
                <div className="kpi-value">{kpiSummary.attendanceRate.toFixed(1)}%</div>
                <span className="kpi-context-pill">
                  {kpiSummary.presentCount + kpiSummary.missingTimeouts}/
                  {kpiSummary.presentCount + kpiSummary.missingTimeouts + kpiSummary.absentCount} shifts
                </span>
              </div>
              <KpiMetricBar
                segments={[
                  {
                    key: 'present',
                    value: kpiSummary.presentCount,
                    background: 'linear-gradient(90deg, #059669, #10b981, #34d399)',
                    title: `Present: ${kpiSummary.presentCount}`,
                  },
                  {
                    key: 'missing',
                    value: kpiSummary.missingTimeouts,
                    background: 'linear-gradient(90deg, #f59e0b, #fbbf24)',
                    title: `Missing Timeout: ${kpiSummary.missingTimeouts}`,
                  },
                  {
                    key: 'absent',
                    value: kpiSummary.absentCount,
                    background: 'linear-gradient(90deg, #ef4444, #f87171)',
                    title: `Absent: ${kpiSummary.absentCount}`,
                  },
                ]}
              />
              <div className="kpi-footer-meta">
                <span className="meta-pill">
                  <span className="dot-emerald" />
                  {kpiSummary.liveOnShiftNow} on shift now
                </span>
                <span className="meta-muted">
                  {isAdmin
                    ? `${kpiSummary.onlineUsersCount} online · ${kpiSummary.todayClockedIn}/${kpiSummary.workforceDenominator} today`
                    : `${kpiSummary.presentCount} present days`}
                </span>
              </div>
            </article>

            <article className="dash-card kpi-card">
              <div className="kpi-card-top">
                <div className="kpi-label-group">
                  <span className="kpi-icon-badge tone-blue">
                    <Clock size={15} />
                  </span>
                  <span className="kpi-label">Logged Hours</span>
                </div>
                {renderDeltaBadge(kpiSummary.hoursDelta, activeCompareText)}
              </div>
              <div className="kpi-value-row">
                <div className="kpi-value">{formatHours(kpiSummary.totalHours)}</div>
                <span className="kpi-context-pill">
                  {Math.max(0, 100 - Math.round(kpiSummary.otSharePct))}% reg · {Math.round(kpiSummary.otSharePct)}% OT
                </span>
              </div>
              <KpiMetricBar
                segments={[
                  {
                    key: 'regular',
                    value: kpiSummary.regularHours,
                    background: 'linear-gradient(90deg, #2563eb, #3b82f6, #06b6d4)',
                    title: `Regular: ${formatHours(kpiSummary.regularHours)}`,
                  },
                  {
                    key: 'overtime',
                    value: kpiSummary.overtimeHours,
                    background: 'linear-gradient(90deg, #f59e0b, #fbbf24)',
                    title: `Overtime: ${formatHours(kpiSummary.overtimeHours)}`,
                  },
                ]}
              />
              <div className="kpi-footer-meta">
                <span className="meta-pill">{formatHours(kpiSummary.regularHours)} regular</span>
                <span className={kpiSummary.otSharePct > 20 ? 'meta-pill warn' : 'meta-muted'}>
                  {formatHours(kpiSummary.overtimeHours)} OT ({kpiSummary.otSharePct}%)
                </span>
              </div>
            </article>

            <article className="dash-card kpi-card">
              <div className="kpi-card-top">
                <div className="kpi-label-group">
                  <span className="kpi-icon-badge tone-violet">
                    <DollarSign size={15} />
                  </span>
                  <span className="kpi-label">{isAdmin ? 'Payroll Run Rate' : 'Estimated Earnings'}</span>
                </div>
                {renderDeltaBadge(kpiSummary.payrollDelta, activeCompareText)}
              </div>
              <div className="kpi-value-row">
                <div className="kpi-value">{formatCurrency(kpiSummary.totalPayroll, true)}</div>
                <span className="kpi-context-pill">
                  {formatCurrency(bounds.days.length ? kpiSummary.totalPayroll / bounds.days.length : 0, true)}/day
                </span>
              </div>
              <KpiMetricBar
                segments={[
                  {
                    key: 'base',
                    value: kpiSummary.basePayroll,
                    background: 'linear-gradient(90deg, #6d28d9, #8b5cf6, #c084fc)',
                    title: `Base Earnings: ${formatCurrency(kpiSummary.basePayroll)}`,
                  },
                  {
                    key: 'manualOt',
                    value: kpiSummary.manualOt,
                    background: 'linear-gradient(90deg, #f59e0b, #fbbf24)',
                    title: `Manual OT: ${formatCurrency(kpiSummary.manualOt)}`,
                  },
                ]}
              />
              <div className="kpi-footer-meta">
                <span className="meta-pill">{formatCurrency(kpiSummary.avgEffectiveRate)}/hr avg</span>
                <span className="manual-ot-meta">
                  <span>+{formatCurrency(kpiSummary.manualOt)} manual OT</span>
                  <span className="dash-info-tooltip">
                    <button
                      type="button"
                      className="dash-info-btn"
                      aria-label="About manual overtime attribution"
                    >
                      <Info size={13} />
                    </button>
                    <span className="dash-info-popover" role="tooltip">
                      Manual overtime adjustments are included in the Payroll Run Rate total, but are not attributed to individual employee rows in Workforce Hours &amp; Utilization.
                    </span>
                  </span>
                </span>
              </div>
            </article>

            <article className="dash-card kpi-card">
              <div className="kpi-card-top">
                <div className="kpi-label-group">
                  <span className="kpi-icon-badge tone-amber">
                    <ShieldAlert size={15} />
                  </span>
                  <span className="kpi-label">Approvals & Exceptions</span>
                </div>
                <span
                  className={`kpi-delta-pill ${kpiSummary.pendingApprovals + kpiSummary.missingTimeouts === 0
                    ? 'delta-up'
                    : 'delta-warn'
                    }`}
                >
                  {kpiSummary.pendingApprovals + kpiSummary.missingTimeouts === 0
                    ? 'All Clear'
                    : `${kpiSummary.pendingApprovals + kpiSummary.missingTimeouts} Action`}
                </span>
              </div>
              <div className="kpi-value-row">
                <div className="kpi-value">{kpiSummary.pendingApprovals}</div>
                <span className="kpi-context-pill">
                  {kpiSummary.pendingApprovals + kpiSummary.missingTimeouts === 0
                    ? '0 open'
                    : `${kpiSummary.missingTimeouts} timeout${kpiSummary.missingTimeouts === 1 ? '' : 's'}`}
                </span>
              </div>
              <KpiMetricBar
                segments={
                  kpiSummary.pendingApprovals + kpiSummary.missingTimeouts === 0
                    ? [
                        {
                          key: 'clear',
                          value: 1,
                          background: 'linear-gradient(90deg, #059669, #10b981, #34d399)',
                          title: 'No pending approvals or timeouts',
                        },
                      ]
                    : [
                        {
                          key: 'pending',
                          value: kpiSummary.pendingApprovals,
                          background: 'linear-gradient(90deg, #7c3aed, #a855f7)',
                          title: `Pending Approvals: ${kpiSummary.pendingApprovals}`,
                        },
                        {
                          key: 'timeouts',
                          value: kpiSummary.missingTimeouts,
                          background: 'linear-gradient(90deg, #f59e0b, #fbbf24)',
                          title: `Missing Timeouts: ${kpiSummary.missingTimeouts}`,
                        },
                      ]
                }
              />
              <div className="kpi-footer-meta">
                <div className="kpi-footer-stack">
                  <span className={kpiSummary.missingTimeouts > 0 ? 'meta-pill warn' : 'meta-muted'}>
                    {kpiSummary.missingTimeouts} missing timeout
                  </span>
                  <span className="meta-muted">
                    {kpiSummary.pendingLeaves} leave · {kpiSummary.pendingSchedules} schedule
                  </span>
                </div>
                <Link
                  to={isAdmin ? '/calendar/requests' : '/calendar/my-requests'}
                  className="meta-link"
                >
                  Review <ArrowRight size={12} />
                </Link>
              </div>
            </article>
          </section>

          {/* Row 2: Primary Analytics Canvas (8 + 4) */}
          <section className="dash-grid-12">
            <article className="dash-card span-8">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Attendance, Hours & Labor Cost Trend</h2>
                  <p className="card-subtitle">
                    Daily cadence across {bounds.days.length} days · Peak{' '}
                    {peakDay.date ? `${formatShortDate(peakDay.date)} (${formatHours(peakDay.totalHours)})` : '—'}
                  </p>
                </div>
                <div className="segmented-control compact">
                  <button
                    type="button"
                    className={`seg-btn ${primaryChartMode === 'hours' ? 'active' : ''}`}
                    onClick={() => setPrimaryChartMode('hours')}
                  >
                    Hours & OT
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${primaryChartMode === 'headcount' ? 'active' : ''}`}
                    onClick={() => setPrimaryChartMode('headcount')}
                  >
                    Headcount
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${primaryChartMode === 'attendance' ? 'active' : ''}`}
                    onClick={() => setPrimaryChartMode('attendance')}
                  >
                    Attendance
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${primaryChartMode === 'payroll' ? 'active' : ''}`}
                    onClick={() => setPrimaryChartMode('payroll')}
                  >
                    Labor Cost
                  </button>
                </div>
              </div>

              <div className="chart-legend-strip">
                {primaryChartMode === 'hours' && (
                  <>
                    <span className="legend-item">
                      <i className="swatch" style={{ background: '#3b82f6' }} /> Regular (
                      {formatHours(kpiSummary.regularHours)})
                    </span>
                    <span className="legend-item">
                      <i className="swatch" style={{ background: '#f59e0b' }} /> Overtime (
                      {formatHours(kpiSummary.overtimeHours)})
                    </span>
                  </>
                )}
                {primaryChartMode === 'headcount' && (
                  <span className="legend-item">
                    <i className="swatch line" style={{ background: '#10b981' }} /> Clocked-In Headcount
                  </span>
                )}
                {primaryChartMode === 'attendance' && (
                  <>
                    <span className="legend-item">
                      <i className="swatch" style={{ background: '#10b981' }} /> Present (
                      {kpiSummary.presentCount})
                    </span>
                    <span className="legend-item">
                      <i className="swatch" style={{ background: '#8b5cf6' }} /> Leave (
                      {kpiSummary.leaveCount})
                    </span>
                    <span className="legend-item">
                      <i className="swatch" style={{ background: '#f59e0b' }} /> Missing Timeout (
                      {kpiSummary.missingTimeouts})
                    </span>
                    <span className="legend-item">
                      <i className="swatch" style={{ background: '#ef4444' }} /> Absent (
                      {kpiSummary.absentCount})
                    </span>
                  </>
                )}
                {primaryChartMode === 'payroll' && (
                  <>
                    <span className="legend-item">
                      <i className="swatch" style={{ background: '#10b981' }} /> Base Earnings (
                      {formatCurrency(kpiSummary.basePayroll)})
                    </span>
                    <span className="legend-item">
                      <i className="swatch" style={{ background: '#8b5cf6' }} /> Manual OT Adjustments (
                      {formatCurrency(kpiSummary.manualOt)})
                    </span>
                  </>
                )}
              </div>

              <PrimaryTrendChart data={dailySeries} mode={primaryChartMode} />
            </article>

            <article className="dash-card span-4">
              <div className="card-head">
                <div>
                  <h2 className="card-title">
                    {donutMode === 'status' ? 'Status Distribution' : 'Workforce Split'}
                  </h2>
                  <p className="card-subtitle">
                    {donutMode === 'status' ? 'Attendance outcomes in window' : 'Employee contract types'}
                  </p>
                </div>
                {isAdmin && (
                  <div className="segmented-control compact">
                    <button
                      type="button"
                      className={`seg-btn ${donutMode === 'status' ? 'active' : ''}`}
                      onClick={() => setDonutMode('status')}
                    >
                      Status
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${donutMode === 'workforce' ? 'active' : ''}`}
                      onClick={() => setDonutMode('workforce')}
                    >
                      Staff
                    </button>
                  </div>
                )}
              </div>

              <DistributionDonut
                data={donutData.items}
                centerLabel={donutData.centerLabel}
                centerValue={donutData.centerValue}
              />

              <div className="donut-legend-list">
                {donutData.items.map((item) => (
                  <div
                    key={item.name}
                    className={`donut-legend-row ${item.value === 0 ? 'is-zero' : ''}`}
                  >
                    <div className="donut-legend-left">
                      <span className="legend-dot" style={{ background: item.color }} />
                      <span className="legend-name">{item.name}</span>
                    </div>
                    <div className="donut-legend-right">
                      <div className="mini-bar-track">
                        <div
                          className="mini-bar-fill"
                          style={{ width: `${item.pct}%`, background: item.color }}
                        />
                      </div>
                      <span className="legend-count">{item.value}</span>
                      <span className="legend-pct">{item.pct}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </article>
          </section>

          {/* Row 3: Leave & Holiday Intelligence + Workforce Leaderboard */}
          <section className="dash-grid-12">
            <article className="dash-card span-5">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Leave & Holiday Intelligence</h2>
                  <p className="card-subtitle">Credits pool, request mix, and upcoming observed holidays</p>
                </div>
                <Link to={isAdmin ? '/leave-management' : '/leave-tracker'} className="card-link-btn">
                  Manage <ArrowRight size={13} />
                </Link>
              </div>

              <div className="credits-utilization-box">
                <div className="credits-top-row">
                  <span>Annual Leave Credits Pool</span>
                  <strong>
                    {leaveAnalytics.approvedDays} / {leaveAnalytics.totalCreditsAllocated} days used (
                    {leaveAnalytics.utilizationPct}%)
                  </strong>
                </div>
                <div className="progress-track-lg">
                  <div
                    className="progress-fill-violet"
                    style={{ width: `${leaveAnalytics.utilizationPct}%` }}
                  />
                </div>
                <div className="credits-sub-row">
                  <span>{leaveAnalytics.creditsRemaining} days remaining</span>
                  <span>{leaveAnalytics.pendingDays} days awaiting approval</span>
                </div>
              </div>

              <LeaveBreakdownChart data={leaveAnalytics.chartData} />

              <div className="holidays-strip">
                <div className="holidays-strip-title">
                  <CalendarIcon size={13} />
                  <span>Upcoming Holidays</span>
                </div>
                {leaveAnalytics.upcomingHolidays.length === 0 ? (
                  <p className="empty-inline-text">No upcoming holidays scheduled.</p>
                ) : (
                  <div className="holiday-chips-grid">
                    {leaveAnalytics.upcomingHolidays.map((h) => (
                      <div key={h.id} className="holiday-chip">
                        <span className="holiday-date">{formatShortDate(h.holiday_date)}</span>
                        <span className="holiday-name">{h.name}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </article>

            <article className="dash-card span-7">
              <div className="card-head wrap-gap">
                <div>
                  <h2 className="card-title">
                    {isAdmin ? 'Workforce Hours & Utilization' : 'My Shift Summary'}
                  </h2>
                  <p className="card-subtitle">
                    {isAdmin
                      ? `Showing ${employeeLeaderboard.items.length} of ${employeeLeaderboard.totalCount} staff · Click any row for punches & leave balance`
                      : 'Your logged hours, overtime split, and earnings in the selected window'}
                  </p>
                </div>

                {isAdmin && (
                  <div className="leaderboard-tools">
                    <div className="inline-search">
                      <Search size={14} />
                      <input
                        type="text"
                        value={leaderboardSearch}
                        onChange={(e) => setLeaderboardSearch(e.target.value)}
                        placeholder="Filter employee..."
                      />
                    </div>
                    <select
                      className="compact-select"
                      value={leaderboardSort}
                      onChange={(e) => setLeaderboardSort(e.target.value)}
                      aria-label="Sort leaderboard"
                    >
                      <option value="hours">By Hours</option>
                      <option value="overtime">By Overtime</option>
                      <option value="earnings">By Earnings</option>
                    </select>
                  </div>
                )}
              </div>

              {isAdmin && (
                <div className="chart-legend-strip lb-legend-strip">
                  <span className="legend-item">
                    <i className="swatch lb-swatch-timed" /> Timed
                  </span>
                  <span className="legend-item">
                    <i className="swatch lb-swatch-fixed" /> Fixed
                  </span>
                  <span className="legend-item">
                    <i className="swatch lb-swatch-ot" /> Overtime
                  </span>
                </div>
              )}

              <div className="leaderboard-table-wrap">
                {employeeLeaderboard.items.length === 0 ? (
                  <div className="chart-empty-state compact">No matching employee records.</div>
                ) : (
                  <div className="leaderboard-list">
                    {employeeLeaderboard.items.map((emp) => {
                      const avatarUrl = resolveAvatarUrl(emp.profile_picture, API_BASE);
                      const empType = (emp.employee_type || 'Timed').toLowerCase() === 'fixed' ? 'fixed' : 'timed';
                      const maxHrs = employeeLeaderboard.maxHours || 1;
                      const regPct = Math.min(100, (emp.regularHours / maxHrs) * 100);
                      const otPct = Math.max(0, Math.min(100 - regPct, (emp.overtimeHours / maxHrs) * 100));
                      const online = isEmployeeOnline(emp.last_active);
                      return (
                        <button
                          key={emp.user_id}
                          type="button"
                          className="leaderboard-row"
                          onClick={() => setSelectedEmployee(emp)}
                        >
                          <div className="lb-employee-cell">
                            <div className="lb-avatar">
                              {avatarUrl ? (
                                <img src={avatarUrl} alt={emp.full_name} />
                              ) : (
                                <span>{getInitials(emp.full_name)}</span>
                              )}
                              <span
                                className={`presence-dot ${emp.isLiveNow ? 'on-shift' : online ? 'online' : 'offline'
                                  }`}
                                title={emp.isLiveNow ? 'On active shift' : online ? 'Online' : 'Offline'}
                              />
                            </div>
                            <div className="lb-name-block">
                              <span className="lb-name">{emp.full_name}</span>
                              <span className="lb-meta">
                                <span className={`type-pill ${empType}`}>
                                  {emp.employee_type}
                                </span>
                                <span>{emp.presentDays}d present</span>
                                {emp.missingCount > 0 && (
                                  <span className="warn-text">· {emp.missingCount} missing out</span>
                                )}
                              </span>
                            </div>
                          </div>

                          <div className="lb-bar-cell">
                            <div
                              className={`lb-stacked-track is-${empType}`}
                              title={`${emp.employee_type} · Reg ${emp.regularHours.toFixed(1)}h · OT ${emp.overtimeHours.toFixed(1)}h`}
                            >
                              <div
                                className={`lb-bar-reg ${empType}`}
                                style={{ width: `${regPct.toFixed(2)}%` }}
                              />
                              {otPct > 0 && (
                                <div
                                  className="lb-bar-ot"
                                  style={{ width: `${otPct.toFixed(2)}%` }}
                                />
                              )}
                            </div>
                          </div>

                          <div className="lb-metrics-cell">
                            <span className="lb-hours">{formatHours(emp.totalHours)}</span>
                            <span className="lb-earnings">{formatCurrency(emp.earnings)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </article>
          </section>

          {/* Row 4: Live Operations Desk (4 + 4 + 4) */}
          <section className="dash-grid-12">
            {/* Column 1: Pending Approvals Queue */}
            <article className="dash-card span-4 ops-card">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Approvals Queue</h2>
                  <p className="card-subtitle">
                    {pendingQueue.length} pending leave & schedule requests
                  </p>
                </div>
                <Link
                  to={isAdmin ? '/calendar/requests' : '/calendar/my-requests'}
                  className="card-link-btn"
                >
                  Open <ArrowRight size={13} />
                </Link>
              </div>

              <div className="ops-scroll-list">
                {pendingQueue.length === 0 ? (
                  <div className="ops-empty">
                    <CheckCircle2 size={24} />
                    <p>Inbox zero — no pending approvals.</p>
                  </div>
                ) : (
                  pendingQueue.slice(0, 6).map((req) => {
                    const key = `${req.isLeave ? 'lv' : 'cal'}-${req.id}`;
                    const busy = approvalBusyId === key;
                    return (
                      <div key={key} className="ops-item">
                        <div className="ops-item-top">
                          <span className="ops-user">{req.user_name}</span>
                          <span className={`ops-badge ${req.isLeave ? 'tone-violet' : 'tone-blue'}`}>
                            {req.event_type}
                          </span>
                        </div>
                        <div className="ops-item-title">{req.title}</div>
                        <div className="ops-item-meta">
                          <span>
                            {req.start_date === req.end_date
                              ? formatShortDate(req.start_date)
                              : `${formatShortDate(req.start_date)} – ${formatShortDate(req.end_date)}`}
                          </span>
                          {req.description && <span className="ops-reason">· {req.description}</span>}
                        </div>
                        {isAdmin && (
                          <div className="ops-actions">
                            <button
                              type="button"
                              className="ops-btn approve"
                              disabled={busy}
                              onClick={() => handleQuickApproval(req, 'approved')}
                            >
                              <Check size={13} /> Approve
                            </button>
                            <button
                              type="button"
                              className="ops-btn reject"
                              disabled={busy}
                              onClick={() => handleQuickApproval(req, 'rejected')}
                            >
                              <X size={13} /> Reject
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </article>

            {/* Column 2: Today's Live Shifts & DTR Exceptions */}
            <article className="dash-card span-4 ops-card">
              <div className="card-head">
                <div>
                  <h2 className="card-title">
                    {rosterTab === 'live' ? "Today's Shift Roster" : 'DTR Exceptions'}
                  </h2>
                  <p className="card-subtitle">
                    {rosterTab === 'live'
                      ? `${todayRoster.length} records logged on ${formatShortDate(todayUS)}`
                      : `${dtrExceptions.length} missing timeouts or absences`}
                  </p>
                </div>
                <div className="segmented-control compact">
                  <button
                    type="button"
                    className={`seg-btn ${rosterTab === 'live' ? 'active' : ''}`}
                    onClick={() => setRosterTab('live')}
                  >
                    Live
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${rosterTab === 'exceptions' ? 'active' : ''}`}
                    onClick={() => setRosterTab('exceptions')}
                  >
                    Alerts ({dtrExceptions.length})
                  </button>
                </div>
              </div>

              <div className="ops-scroll-list">
                {rosterTab === 'live' ? (
                  todayRoster.length === 0 ? (
                    <div className="ops-empty">
                      <Clock size={24} />
                      <p>No clock-ins recorded yet today.</p>
                    </div>
                  ) : (
                    todayRoster.slice(0, 7).map((rec) => {
                      const onShift =
                        !isValidPunch(rec.pm_out) && (isValidPunch(rec.am_in) || isValidPunch(rec.pm_in));
                      const onLunch =
                        isValidPunch(rec.am_out) && !isValidPunch(rec.pm_in) && !isValidPunch(rec.pm_out);
                      return (
                        <button
                          key={rec.id}
                          type="button"
                          className="ops-item compact interactive"
                          onClick={() => handleInspectUser(rec.user_id)}
                        >
                          <div className="ops-item-top">
                            <span className="ops-user">
                              <span
                                className={`inline-status-dot ${onLunch ? 'lunch' : onShift ? 'active' : 'done'
                                  }`}
                              />
                              {rec.full_name}
                            </span>
                            <span className="ops-time-pill">
                              {onLunch ? 'Lunch Break' : onShift ? 'Active Shift' : rec.status}
                            </span>
                          </div>
                          <div className="punch-grid">
                            <span>AM In: {formatTime12h(rec.am_in)}</span>
                            <span>AM Out: {formatTime12h(rec.am_out)}</span>
                            <span>PM In: {formatTime12h(rec.pm_in)}</span>
                            <span>PM Out: {formatTime12h(rec.pm_out)}</span>
                          </div>
                        </button>
                      );
                    })
                  )
                ) : dtrExceptions.length === 0 ? (
                  <div className="ops-empty">
                    <Sparkles size={24} />
                    <p>Zero missing timeouts or absences in this window.</p>
                  </div>
                ) : (
                  dtrExceptions.map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      className="ops-item compact interactive"
                      onClick={() => handleInspectUser(rec.user_id)}
                    >
                      <div className="ops-item-top">
                        <span className="ops-user">{rec.full_name}</span>
                        <span
                          className={`ops-badge ${rec.status === 'Absent' ? 'tone-red' : 'tone-amber'
                            }`}
                        >
                          {rec.status}
                        </span>
                      </div>
                      <div className="ops-item-meta">
                        <span>{formatShortDate(rec.date)}</span>
                        <span>· AM In: {formatTime12h(rec.am_in)}</span>
                        <span>· PM Out: {formatTime12h(rec.pm_out)}</span>
                      </div>
                    </button>
                  ))
                )}
              </div>

              <div className="ops-footer-link">
                <Link to={isAdmin ? '/admin-dtr' : '/dtr'} className="card-link-btn">
                  Open Full Time Records <ArrowRight size={13} />
                </Link>
              </div>
            </article>

            {/* Column 3: System Audit & Communications Pulse */}
            <article className="dash-card span-4 ops-card">
              <div className="card-head wrap-gap">
                <div>
                  <h2 className="card-title">System & Comms Pulse</h2>
                  <p className="card-subtitle">
                    {auditTab === 'emails'
                      ? '7-day outbound email volume & archive'
                      : '7-day audit volume, dispatches & alerts'}
                  </p>
                </div>
                <div className="segmented-control compact">
                  <button
                    type="button"
                    className={`seg-btn ${auditTab === 'logs' ? 'active' : ''}`}
                    onClick={() => setAuditTab('logs')}
                  >
                    Audit
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      className={`seg-btn ${auditTab === 'emails' ? 'active' : ''}`}
                      onClick={() => setAuditTab('emails')}
                    >
                      Emails {(emailStorage.total_emails || sentEmails.length) > 0 ? `(${emailStorage.total_emails || sentEmails.length})` : ''}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`seg-btn ${auditTab === 'alerts' ? 'active' : ''}`}
                    onClick={() => setAuditTab('alerts')}
                  >
                    Alerts {unreadCount > 0 ? `(${unreadCount})` : ''}
                  </button>
                </div>
              </div>

              <ActivityPulseChart
                data={auditTab === 'emails' ? emailActivitySeries : logActivitySeries}
                color={auditTab === 'emails' ? '#3b82f6' : '#6366f1'}
                seriesLabel={auditTab === 'emails' ? 'Emails Sent' : 'System Activity'}
                unit={auditTab === 'emails' ? 'emails' : 'events'}
              />

              <div className="ops-scroll-list small">
                {auditTab === 'logs' &&
                  (systemLogs.length === 0 ? (
                    <div className="ops-empty">
                      <FileText size={22} />
                      <p>No audit logs found.</p>
                    </div>
                  ) : (
                    systemLogs.slice(0, 6).map((log) => {
                      const cat = getLogCategory(log.action);
                      return (
                        <div key={log.id} className="audit-row">
                          <span className={`audit-pill tone-${cat.tone}`}>{cat.label}</span>
                          <div className="audit-content">
                            <div className="audit-title">
                              <strong>{log.user_name || 'System'}</strong> · {log.action.replace(/_/g, ' ')}
                            </div>
                            <div className="audit-desc">{log.description}</div>
                          </div>
                          <span className="audit-time">{formatRelativeTimestamp(log.created_at)}</span>
                        </div>
                      );
                    })
                  ))}

                {auditTab === 'emails' && isAdmin && (
                  <>
                    <div className="email-storage-summary">
                      <span>
                        <Mail size={13} /> {emailStorage.total_emails || sentEmails.length} sent
                      </span>
                      <span>
                        <Paperclip size={12} /> {emailStorage.total_attachments || 0} files
                      </span>
                      <span>{formatBytes(emailStorage.total_bytes || 0)}</span>
                    </div>
                    {sentEmails.length === 0 ? (
                      <div className="ops-empty">
                        <Inbox size={22} />
                        <p>No sent emails archived yet.</p>
                      </div>
                    ) : (
                      sentEmails.slice(0, 6).map((mail) => (
                        <button
                          key={mail.id}
                          type="button"
                          className="audit-row interactive"
                          onClick={() => handleInspectEmail(mail)}
                          title="Inspect archived email & stored files"
                        >
                          <span className="audit-pill tone-blue">{mail.folder_path || 'Mail'}</span>
                          <div className="audit-content">
                            <div className="audit-title">
                              {mail.subject || '(No subject)'}
                              {mail.attachment_name && (
                                <span className="email-att-inline" title={mail.attachment_name}>
                                  <Paperclip size={11} />
                                </span>
                              )}
                            </div>
                            <div className="audit-desc">
                              {mail.from_email} → {mail.recipient}
                            </div>
                          </div>
                          <span className="audit-time">{formatRelativeTimestamp(mail.created_at)}</span>
                        </button>
                      ))
                    )}
                  </>
                )}

                {auditTab === 'alerts' &&
                  (notifications.length === 0 ? (
                    <div className="ops-empty">
                      <Bell size={22} />
                      <p>You have no notifications.</p>
                    </div>
                  ) : (
                    notifications.slice(0, 6).map((n) => (
                      <div key={n.id} className="audit-row">
                        <span
                          className={`audit-pill ${parseInt(n.is_read, 10) === 0 ? 'tone-amber' : 'tone-slate'
                            }`}
                        >
                          {parseInt(n.is_read, 10) === 0 ? 'New' : 'Read'}
                        </span>
                        <div className="audit-content">
                          <div className="audit-desc">{n.message}</div>
                        </div>
                        <span className="audit-time">
                          {formatRelativeTimestamp(n.created_at || n.timestamp)}
                        </span>
                      </div>
                    ))
                  ))}
              </div>

              {isAdmin && (
                <div className="ops-footer-link dual">
                  <Link to="/logs" className="card-link-btn">
                    <Activity size={13} /> System Logs
                  </Link>
                  <Link to="/sent-emails" className="card-link-btn">
                    <Mail size={13} /> Sent Archive
                  </Link>
                </div>
              )}
            </article>
          </section>
        </>
      )}

      {/* Employee Telemetry Quick-Inspect Modal */}
      {selectedEmployee && selectedEmployeeDetails && (
        <div className="emp-drawer-backdrop" onClick={() => setSelectedEmployee(null)}>
          <div className="emp-drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="emp-drawer-header">
              <div className="emp-drawer-identity">
                <div className="lb-avatar large">
                  {resolveAvatarUrl(selectedEmployee.profile_picture, API_BASE) ? (
                    <img
                      src={resolveAvatarUrl(selectedEmployee.profile_picture, API_BASE)}
                      alt={selectedEmployee.full_name}
                    />
                  ) : (
                    <span>{getInitials(selectedEmployee.full_name)}</span>
                  )}
                </div>
                <div>
                  <h3>{selectedEmployee.full_name}</h3>
                  <p>
                    {selectedEmployee.employee_type} · {selectedEmployee.role} ·{' '}
                    {selectedEmployee.isLiveNow ? 'Currently on shift' : 'Off shift'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="drawer-close-btn"
                onClick={() => setSelectedEmployee(null)}
                aria-label="Close employee snapshot"
              >
                <X size={18} />
              </button>
            </div>

            <div className="emp-drawer-kpis">
              <div className="drawer-stat">
                <span>Window Hours</span>
                <strong>{formatHours(selectedEmployee.totalHours)}</strong>
              </div>
              <div className="drawer-stat">
                <span>Overtime</span>
                <strong>{formatHours(selectedEmployee.overtimeHours)}</strong>
              </div>
              <div className="drawer-stat">
                <span>Earnings</span>
                <strong>{formatCurrency(selectedEmployee.earnings)}</strong>
              </div>
              <div className="drawer-stat">
                <span>Leave Left</span>
                <strong>
                  {selectedEmployeeDetails.remainingLeaves} / {selectedEmployee.leave_credits}d
                </strong>
              </div>
            </div>

            <div className="emp-drawer-section">
              <h4>Recent Attendance Punches</h4>
              {selectedEmployeeDetails.records.length === 0 ? (
                <p className="empty-inline-text">No recent attendance records.</p>
              ) : (
                <div className="drawer-table-wrap">
                  <table className="drawer-mini-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>AM In</th>
                        <th>PM Out</th>
                        <th>Hours</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedEmployeeDetails.records.map((r) => (
                        <tr key={r.id}>
                          <td>{formatShortDate(r.date)}</td>
                          <td>{formatTime12h(r.am_in)}</td>
                          <td>{formatTime12h(r.pm_out)}</td>
                          <td>{formatHours(r.total_hours)}</td>
                          <td>
                            <span className="status-chip">{r.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {selectedEmployeeDetails.leaves.length > 0 && (
              <div className="emp-drawer-section">
                <h4>Recent Leave Requests</h4>
                <div className="drawer-leave-list">
                  {selectedEmployeeDetails.leaves.map((lv) => (
                    <div key={lv.id} className="drawer-leave-row">
                      <span>
                        <strong>{lv.leave_type}</strong> · {formatShortDate(lv.start_date)} ({lv.total_days}d)
                      </span>
                      <span className={`ops-badge ${lv.status === 'approved' ? 'tone-emerald' : lv.status === 'pending' ? 'tone-amber' : 'tone-red'}`}>
                        {lv.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sent Email Quick-Inspect Drawer */}
      {selectedEmail && (
        <div className="emp-drawer-backdrop" onClick={() => setSelectedEmail(null)}>
          <div
            className="emp-drawer-panel email-drawer-panel"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Sent Email Inspection"
          >
            <div className="emp-drawer-header">
              <div className="emp-drawer-identity">
                <div className="lb-avatar large email-drawer-icon">
                  <Mail size={20} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <h3>{selectedEmail.subject || '(No subject)'}</h3>
                  <p>
                    Sent {formatRelativeTimestamp(selectedEmail.created_at)} ·{' '}
                    {selectedEmail.sender_name || selectedEmail.from_email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="drawer-close-btn"
                onClick={() => setSelectedEmail(null)}
                aria-label="Close email inspection"
              >
                <X size={18} />
              </button>
            </div>

            <div className="emp-drawer-kpis">
              <div className="drawer-stat">
                <span>From</span>
                <strong className="drawer-stat-sm">{selectedEmail.from_email}</strong>
              </div>
              <div className="drawer-stat">
                <span>To</span>
                <strong className="drawer-stat-sm">{selectedEmail.recipient}</strong>
              </div>
              <div className="drawer-stat">
                <span>Archive Folder</span>
                <strong className="drawer-stat-sm">
                  <code>sent_emails/{selectedEmail.folder_path}/</code>
                </strong>
              </div>
              <div className="drawer-stat">
                <span>Stored Size</span>
                <strong>
                  {formatBytes(
                    (Number(selectedEmail.file_size) || 0) +
                      (Number(selectedEmail.attachment_size) || 0)
                  )}
                </strong>
              </div>
            </div>

            <div className="email-drawer-actions">
              {selectedEmail.pdf_exists && (
                <>
                  <a
                    href={getEmailDownloadUrl(selectedEmail.id, 'pdf', true)}
                    className="drawer-action-btn primary"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={14} /> Open .PDF
                  </a>
                  <a
                    href={getEmailDownloadUrl(selectedEmail.id, 'pdf', false)}
                    className="drawer-action-btn"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Download size={14} /> .PDF
                  </a>
                </>
              )}
              {selectedEmail.eml_exists && (
                <a
                  href={getEmailDownloadUrl(selectedEmail.id, 'eml', false)}
                  className="drawer-action-btn"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Download size={14} /> .EML
                </a>
              )}
              {selectedEmail.html_exists && (
                <a
                  href={getEmailDownloadUrl(selectedEmail.id, 'html', false)}
                  className="drawer-action-btn"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Download size={14} /> .HTML
                </a>
              )}
              {selectedEmail.attachment_name && selectedEmail.attachment_exists && (
                <a
                  href={getEmailDownloadUrl(selectedEmail.id, 'attachment', true)}
                  className="drawer-action-btn primary"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={14} /> {selectedEmail.attachment_name}
                </a>
              )}
              <Link to="/sent-emails" className="drawer-action-btn push-right">
                <FolderOpen size={14} /> Open Directory
              </Link>
            </div>

            <div className="emp-drawer-section" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 260 }}>
              <h4>Archived Email Preview</h4>
              {emailDetailLoading && !selectedEmail.message_html ? (
                <div className="ops-empty">
                  <RefreshCw size={20} className="spinning" />
                  <p>Loading stored email body...</p>
                </div>
              ) : (
                <iframe
                  title="Dashboard Sent Email Preview"
                  className="dash-email-preview-frame"
                  sandbox=""
                  srcDoc={renderEmailPreviewHtml(selectedEmail.message_html)}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DtrDashboardPage;
