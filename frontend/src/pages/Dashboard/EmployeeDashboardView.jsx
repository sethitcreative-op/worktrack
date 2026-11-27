import React, { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Calendar as CalendarIcon,
  CheckCircle2,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  formatShortDate,
  formatHours,
} from './dashboardUtils';
import {
  PrimaryTrendChart,
  DistributionDonut,
  LeaveBreakdownChart,
} from './DashboardCharts';

function groupUserCalendarEvents(events, userId) {
  const mine = events
    .filter((evt) => !evt._isVirtual && !evt._isHoliday && String(evt.user_id) === String(userId))
    .sort((a, b) => {
      if ((a.status || '') !== (b.status || '')) return (a.status || '').localeCompare(b.status || '');
      if ((a.event_type || '') !== (b.event_type || '')) return (a.event_type || '').localeCompare(b.event_type || '');
      if ((a.title || '') !== (b.title || '')) return (a.title || '').localeCompare(b.title || '');
      return String(a.event_date || '').localeCompare(String(b.event_date || ''));
    });

  const grouped = [];
  let curr = null;

  for (const evt of mine) {
    if (!curr) {
      curr = {
        ...evt,
        isLeave: false,
        start_date: evt.event_date,
        end_date: evt.event_date,
        total_days: 1,
      };
      grouped.push(curr);
      continue;
    }

    const prevDt = new Date(`${curr.end_date}T00:00:00Z`);
    const nextDt = new Date(`${evt.event_date}T00:00:00Z`);
    const diffDays = Math.round(Math.abs(nextDt - prevDt) / 86400000);

    if (
      curr.status === evt.status &&
      curr.event_type === evt.event_type &&
      curr.title === evt.title &&
      diffDays === 1
    ) {
      curr.end_date = evt.event_date;
      curr.total_days += 1;
    } else {
      curr = {
        ...evt,
        isLeave: false,
        start_date: evt.event_date,
        end_date: evt.event_date,
        total_days: 1,
      };
      grouped.push(curr);
    }
  }

  return grouped;
}

const EmployeeDashboardView = ({
  userProfile,
  todayUS,
  bounds,
  dailySeries,
  kpiSummary,
  donutData,
  leaveAnalytics,
  leaveRequests,
  calendarEvents,
  peakDay,
}) => {
  const navigate = useNavigate();
  const [primaryChartMode, setPrimaryChartMode] = useState('hours');
  const [requestFilter, setRequestFilter] = useState('all'); // 'all' | 'pending' | 'approved'

  // Unified personal requests tracker (Pending + Approved + Rejected)
  const myRequestsAll = useMemo(() => {
    const groupedSchedule = groupUserCalendarEvents(calendarEvents, userProfile?.id).map((evt) => {
      const opt = (evt.schedule_option || '').trim();
      const typeLabel =
        evt.event_type === 'WS' || evt.title === 'Work Shift'
          ? 'Work Shift'
          : evt.event_type === 'VL'
            ? 'Leave'
            : evt.event_type || 'Schedule';
      return {
        key: `cal-${evt.id}`,
        isLeave: false,
        categoryLabel: typeLabel,
        title: opt && opt !== 'none' ? `${evt.title || typeLabel} (${opt})` : evt.title || typeLabel,
        start_date: evt.start_date,
        end_date: evt.end_date,
        total_days: evt.total_days,
        status: evt.status || 'pending',
        note: evt.description || '',
        created_at: evt.created_at || evt.start_date,
      };
    });

    const mappedLeaves = leaveRequests
      .filter((lr) => String(lr.user_id) === String(userProfile?.id) && lr.status !== 'cancelled')
      .map((lr) => ({
        key: `lv-${lr.id}`,
        isLeave: true,
        categoryLabel: 'Time Off',
        title: lr.leave_type || 'Leave Request',
        start_date: lr.start_date,
        end_date: lr.end_date,
        total_days: Number(lr.total_days) || 1,
        status: lr.status || 'pending',
        note: lr.admin_remarks ? `Admin: ${lr.admin_remarks}` : lr.reason || '',
        created_at: lr.created_at || lr.start_date,
      }));

    return [...groupedSchedule, ...mappedLeaves].sort((a, b) => {
      const tA = new Date(a.created_at || a.start_date).getTime();
      const tB = new Date(b.created_at || b.start_date).getTime();
      return tB - tA;
    });
  }, [calendarEvents, leaveRequests, userProfile?.id]);

  const filteredRequests = useMemo(() => {
    if (requestFilter === 'all') return myRequestsAll;
    return myRequestsAll.filter((r) => r.status === requestFilter);
  }, [myRequestsAll, requestFilter]);

  const upcomingSchedules = useMemo(
    () =>
      myRequestsAll
        .filter((item) => item.status !== 'rejected' && item.end_date >= todayUS)
        .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date))),
    [myRequestsAll, todayUS]
  );

  const requestCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    myRequestsAll.forEach((r) => {
      if (r.status === 'pending') pending += 1;
      else if (r.status === 'approved') approved += 1;
    });
    return { pending, approved, total: myRequestsAll.length };
  }, [myRequestsAll]);

  return (
    <>
      {/* Row 1: Personal Hours & Attendance Trend (8) + Attendance Breakdown Donut (4) */}
      <section className="dash-grid-12">
        <article className="dash-card span-8">
          <div className="card-head">
            <div>
              <h2 className="card-title">My Hours & Attendance Trend</h2>
              <p className="card-subtitle">
                Personal daily log across {bounds.days.length}{' '}
                {bounds.days.length === 1 ? 'day' : 'days'} · Peak{' '}
                {peakDay.date && peakDay.totalHours > 0
                  ? `${formatShortDate(peakDay.date)} (${formatHours(peakDay.totalHours)})`
                  : '—'}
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
                className={`seg-btn ${primaryChartMode === 'attendance' ? 'active' : ''}`}
                onClick={() => setPrimaryChartMode('attendance')}
              >
                Attendance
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
                <span className="legend-item">
                  <i className="swatch line" style={{ background: '#10b981' }} /> Total Daily Hours
                </span>
              </>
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
          </div>

          <PrimaryTrendChart data={dailySeries} mode={primaryChartMode} isEmployee />
        </article>

        <article className="dash-card span-4">
          <div className="card-head">
            <div>
              <h2 className="card-title">My Attendance Mix</h2>
              <p className="card-subtitle">Status breakdown in selected period</p>
            </div>
          </div>

          <DistributionDonut
            data={donutData.items}
            centerLabel="Days"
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

      {/* Row 3: My Leave & Holidays (5) + My Requests Tracker & Schedule (7) */}
      <section className="dash-grid-12">
        <article className="dash-card span-5">
          <div className="card-head">
            <div>
              <h2 className="card-title">My Leave & Upcoming Holidays</h2>
              <p className="card-subtitle">Personal leave credit balance and observed company holidays</p>
            </div>
            <Link to="/leave-tracker" className="card-link-btn">
              Leave Tracker <ArrowRight size={13} />
            </Link>
          </div>

          <div className="credits-utilization-box">
            <div className="credits-top-row">
              <span>My Annual Leave Balance</span>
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
              <span>{leaveAnalytics.creditsRemaining} days available</span>
              <span>{leaveAnalytics.pendingDays} days pending approval</span>
            </div>
          </div>

          {leaveAnalytics.chartData.length > 0 ? (
            <LeaveBreakdownChart data={leaveAnalytics.chartData} />
          ) : (
            <div className="emp-leave-empty-card">
              <Sparkles size={18} />
              <div>
                <strong>No leave requests submitted yet</strong>
                <p>Plan time off from the Calendar or track your annual balance in Leave Tracker.</p>
              </div>
            </div>
          )}

          <div className="holidays-strip">
            <div className="holidays-strip-title">
              <CalendarIcon size={13} />
              <span>Upcoming Observed Holidays</span>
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

        {/* My Requests Tracker & Schedule */}
        <article className="dash-card span-7 ops-card">
          <div className="card-head wrap-gap">
            <div>
              <h2 className="card-title">My Requests Tracker</h2>
              <p className="card-subtitle">
                {requestCounts.pending} pending · {requestCounts.approved} approved ·{' '}
                {upcomingSchedules.length} upcoming {upcomingSchedules.length === 1 ? 'schedule' : 'schedules'}
              </p>
            </div>
            <div className="emp-card-actions-inline">
              <div className="segmented-control compact">
                <button
                  type="button"
                  className={`seg-btn ${requestFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setRequestFilter('all')}
                >
                  All
                </button>
                <button
                  type="button"
                  className={`seg-btn ${requestFilter === 'pending' ? 'active' : ''}`}
                  onClick={() => setRequestFilter('pending')}
                >
                  Pending
                </button>
                <button
                  type="button"
                  className={`seg-btn ${requestFilter === 'approved' ? 'active' : ''}`}
                  onClick={() => setRequestFilter('approved')}
                >
                  Approved
                </button>
              </div>
              <Link to="/calendar" className="card-link-btn">
                Calendar <ArrowRight size={13} />
              </Link>
            </div>
          </div>

          <div className="emp-tracker-split">
            <div className="emp-tracker-pane">
              <div className="emp-section-subhead">
                <span>Requests</span>
                <span className="meta-muted">{filteredRequests.length} total</span>
              </div>
              <div className="ops-scroll-list">
                {filteredRequests.length === 0 ? (
                  <div className="ops-empty">
                    <CheckCircle2 size={24} />
                    <p>
                      {requestFilter === 'pending'
                        ? 'No pending schedule or leave requests.'
                        : 'No requests found in this filter.'}
                    </p>
                  </div>
                ) : (
                  filteredRequests.slice(0, 6).map((req) => {
                    const statusTone =
                      req.status === 'approved'
                        ? 'emerald'
                        : req.status === 'rejected'
                          ? 'red'
                          : 'amber';
                    return (
                      <div key={req.key} className="ops-item">
                        <div className="ops-item-top">
                          <span className={`ops-badge ${req.isLeave ? 'tone-violet' : 'tone-blue'}`}>
                            {req.categoryLabel}
                          </span>
                          <span className={`ops-badge tone-${statusTone}`}>{req.status}</span>
                        </div>
                        <div className="ops-item-title">{req.title}</div>
                        <div className="ops-item-meta">
                          <span>
                            {req.start_date === req.end_date
                              ? formatShortDate(req.start_date, true)
                              : `${formatShortDate(req.start_date)} – ${formatShortDate(req.end_date, true)}`}
                          </span>
                          {req.total_days > 1 && <span>· {req.total_days}d</span>}
                          {req.note && <span className="ops-reason">· {req.note}</span>}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="emp-tracker-pane">
              <div className="emp-section-subhead">
                <span>Schedule</span>
                <span className="meta-muted">From {formatShortDate(todayUS)}</span>
              </div>
              <div className="ops-scroll-list">
                {upcomingSchedules.length === 0 ? (
                  <div className="ops-empty">
                    <CalendarIcon size={24} />
                    <p>No upcoming shifts or leaves scheduled.</p>
                  </div>
                ) : (
                  upcomingSchedules.slice(0, 6).map((sched) => {
                    const statusTone = sched.status === 'approved' ? 'emerald' : 'amber';
                    return (
                      <div key={`sched-${sched.key}`} className="ops-item">
                        <div className="ops-item-top">
                          <span className={`ops-badge ${sched.isLeave ? 'tone-violet' : 'tone-blue'}`}>
                            {sched.categoryLabel}
                          </span>
                          <span className={`ops-badge tone-${statusTone}`}>{sched.status}</span>
                        </div>
                        <div className="ops-item-title">{sched.title}</div>
                        <div className="ops-item-meta">
                          <span>
                            {sched.start_date === sched.end_date
                              ? formatShortDate(sched.start_date, true)
                              : `${formatShortDate(sched.start_date)} – ${formatShortDate(sched.end_date, true)}`}
                          </span>
                          {sched.total_days > 1 && <span>· {sched.total_days}d</span>}
                          {sched.note && <span className="ops-reason">· {sched.note}</span>}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <div className="ops-footer-link dual">
            <button
              type="button"
              className="card-link-btn btn-as-link"
              onClick={() => navigate('/calendar', { state: { openRequestModal: true } })}
            >
              <Plus size={13} /> New Request
            </button>
            <Link to="/calendar/my-requests" className="card-link-btn">
              All Requests <ArrowRight size={13} />
            </Link>
          </div>
        </article>
      </section>
    </>
  );
};

export default EmployeeDashboardView;
