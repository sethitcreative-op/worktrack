import React from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { formatCurrency, formatShortDate } from './dashboardUtils';

const SERIES_COLORS = {
  regularHours: '#3b82f6',
  overtimeHours: '#f59e0b',
  totalHours: '#10b981',
  headcount: '#10b981',
  presentCount: '#10b981',
  leaveCount: '#8b5cf6',
  missingCount: '#f59e0b',
  absentCount: '#ef4444',
  payroll: '#10b981',
};

const renderStackedBarShape = (stackKeys) => (props) => {
  const { x, y, width, height, fill, payload, dataKey } = props;
  if (!width || !height || width <= 0 || height <= 0) return null;

  const keyIndex = stackKeys.indexOf(dataKey);
  const isTopSegment =
    keyIndex === -1 ||
    stackKeys.slice(keyIndex + 1).every((k) => Number(payload?.[k] || 0) <= 0);

  if (!isTopSegment) {
    return <rect x={x} y={y} width={width} height={height} fill={fill} />;
  }

  const r = Math.min(5, width / 2, height);
  const d = [
    `M ${x},${y + height}`,
    `L ${x},${y + r}`,
    `Q ${x},${y} ${x + r},${y}`,
    `L ${x + width - r},${y}`,
    `Q ${x + width},${y} ${x + width},${y + r}`,
    `L ${x + width},${y + height}`,
    'Z',
  ].join(' ');

  return <path d={d} fill={fill} />;
};

const HOURS_STACK_KEYS = ['regularHours', 'overtimeHours'];
const ATTENDANCE_STACK_KEYS = ['presentCount', 'leaveCount', 'missingCount', 'absentCount'];
const renderHoursBar = renderStackedBarShape(HOURS_STACK_KEYS);
const renderAttendanceBar = renderStackedBarShape(ATTENDANCE_STACK_KEYS);

export const KpiMetricBar = ({ segments = [], emptyColor = 'var(--dash-hover)' }) => {
  const total = segments.reduce((sum, seg) => sum + Math.max(0, Number(seg.value) || 0), 0);

  return (
    <div className="kpi-meter-track" role="img" aria-label="Metric breakdown">
      {total <= 0 ? (
        <div className="kpi-meter-empty" style={{ background: emptyColor }} />
      ) : (
        segments.map((seg) => {
          const val = Math.max(0, Number(seg.value) || 0);
          if (val <= 0) return null;
          const pct = (val / total) * 100;
          return (
            <div
              key={seg.key}
              className="kpi-meter-segment"
              style={{ width: `${pct.toFixed(2)}%`, background: seg.background }}
              title={seg.title}
            />
          );
        })
      )}
    </div>
  );
};

const AnalyticsTooltip = ({ active, payload, label, mode, isEmployee = false }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;

  return (
    <div className="dash-tooltip">
      <div className="dash-tooltip-header">{formatShortDate(label)}</div>
      <div className="dash-tooltip-body">
        {payload.map((entry) => {
          let formattedVal = entry.value;
          if (mode === 'payroll' || entry.dataKey === 'payroll') {
            formattedVal = formatCurrency(entry.value);
          } else if (
            entry.dataKey === 'regularHours' ||
            entry.dataKey === 'overtimeHours' ||
            entry.dataKey === 'totalHours'
          ) {
            formattedVal = `${Number(entry.value || 0).toFixed(1)}h`;
          } else if (entry.dataKey === 'headcount') {
            formattedVal = `${Number(entry.value || 0)} staff`;
          } else if (entry.dataKey === 'attendanceRate') {
            formattedVal = `${Number(entry.value || 0).toFixed(0)}%`;
          }
          const dotColor = SERIES_COLORS[entry.dataKey] || entry.color;
          return (
            <div key={entry.dataKey} className="dash-tooltip-row">
              <span className="dash-tooltip-label">
                <span className="dash-tooltip-dot" style={{ backgroundColor: dotColor }} />
                {entry.name}
              </span>
              <span className="dash-tooltip-value">{formattedVal}</span>
            </div>
          );
        })}
        {mode === 'hours' && point && (
          <div className="dash-tooltip-summary">
            <div className="dash-tooltip-row">
              <span className="dash-tooltip-label">Total Hours</span>
              <span className="dash-tooltip-value">{Number(point.totalHours || 0).toFixed(1)}h</span>
            </div>
            {!isEmployee && (
              <div className="dash-tooltip-row">
                <span className="dash-tooltip-label">Clocked-In Staff</span>
                <span className="dash-tooltip-value">{Number(point.headcount || 0)}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const PrimaryTrendChart = ({ data, mode, isEmployee = false }) => {
  if (!data || data.length === 0) {
    return (
      <div className="chart-empty-state">
        <span>No attendance telemetry recorded in this window.</span>
      </div>
    );
  }

  return (
    <div className="primary-chart-wrap">
      <ResponsiveContainer width="100%" height={290}>
        {mode === 'hours' ? (
          <BarChart data={data} barCategoryGap="24%" margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
            <defs>
              <linearGradient id="barRegularGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#60a5fa" />
                <stop offset="100%" stopColor="#2563eb" />
              </linearGradient>
              <linearGradient id="barOvertimeGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fbbf24" />
                <stop offset="100%" stopColor="#d97706" />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--dash-grid)" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={(v) => formatShortDate(v)}
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={{ stroke: 'var(--dash-grid)' }}
              tickLine={false}
              tickMargin={8}
              minTickGap={22}
            />
            <YAxis
              width={54}
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => `${v}h`}
              label={{
                value: 'Hours',
                angle: -90,
                position: 'insideLeft',
                offset: 6,
                style: {
                  fill: 'var(--dash-axis-text, #94a3b8)',
                  fontSize: 11,
                  fontWeight: 600,
                  textAnchor: 'middle',
                },
              }}
            />
            <Tooltip
              content={<AnalyticsTooltip mode={mode} isEmployee={isEmployee} />}
              cursor={{ fill: 'var(--dash-hover)' }}
            />
            <Bar
              dataKey="regularHours"
              name="Regular Hours"
              stackId="hours"
              fill="url(#barRegularGrad)"
              shape={renderHoursBar}
              maxBarSize={28}
              animationDuration={550}
              animationEasing="ease-out"
            />
            <Bar
              dataKey="overtimeHours"
              name="Overtime Hours"
              stackId="hours"
              fill="url(#barOvertimeGrad)"
              shape={renderHoursBar}
              maxBarSize={28}
              animationDuration={650}
              animationEasing="ease-out"
            />
          </BarChart>
        ) : mode === 'headcount' ? (
          <AreaChart data={data} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
            <defs>
              <linearGradient id="headcountGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.32} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--dash-grid)" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={(v) => formatShortDate(v)}
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={{ stroke: 'var(--dash-grid)' }}
              tickLine={false}
              tickMargin={8}
              minTickGap={22}
            />
            <YAxis
              width={48}
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              allowDecimals={false}
              label={{
                value: 'Staff',
                angle: -90,
                position: 'insideLeft',
                offset: 6,
                style: {
                  fill: 'var(--dash-axis-text, #94a3b8)',
                  fontSize: 11,
                  fontWeight: 600,
                  textAnchor: 'middle',
                },
              }}
            />
            <Tooltip content={<AnalyticsTooltip mode={mode} isEmployee={isEmployee} />} />
            <Area
              type="monotone"
              dataKey="headcount"
              name="Clocked-In Staff"
              stroke="#10b981"
              strokeWidth={2.25}
              fill="url(#headcountGradient)"
              dot={data.length === 1 ? { r: 4, fill: '#10b981', strokeWidth: 2, stroke: '#fff' } : false}
              activeDot={{ r: 5, fill: '#10b981', strokeWidth: 2, stroke: '#fff' }}
              animationDuration={600}
              animationEasing="ease-out"
            />
          </AreaChart>
        ) : mode === 'attendance' ? (
          <BarChart data={data} barCategoryGap="24%" margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
            <defs>
              <linearGradient id="barPresentGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#34d399" />
                <stop offset="100%" stopColor="#059669" />
              </linearGradient>
              <linearGradient id="barLeaveGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#a78bfa" />
                <stop offset="100%" stopColor="#7c3aed" />
              </linearGradient>
              <linearGradient id="barMissingGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fbbf24" />
                <stop offset="100%" stopColor="#d97706" />
              </linearGradient>
              <linearGradient id="barAbsentGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f87171" />
                <stop offset="100%" stopColor="#dc2626" />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--dash-grid)" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={(v) => formatShortDate(v)}
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={{ stroke: 'var(--dash-grid)' }}
              tickLine={false}
              tickMargin={8}
              minTickGap={22}
            />
            <YAxis
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              allowDecimals={false}
            />
            <Tooltip content={<AnalyticsTooltip mode={mode} />} cursor={{ fill: 'var(--dash-hover)' }} />
            <Bar dataKey="presentCount" name="Present" stackId="att" fill="url(#barPresentGrad)" shape={renderAttendanceBar} maxBarSize={26} animationDuration={550} animationEasing="ease-out" />
            <Bar dataKey="leaveCount" name="On Leave" stackId="att" fill="url(#barLeaveGrad)" shape={renderAttendanceBar} maxBarSize={26} animationDuration={600} animationEasing="ease-out" />
            <Bar dataKey="missingCount" name="Missing Timeout" stackId="att" fill="url(#barMissingGrad)" shape={renderAttendanceBar} maxBarSize={26} animationDuration={650} animationEasing="ease-out" />
            <Bar dataKey="absentCount" name="Absent" stackId="att" fill="url(#barAbsentGrad)" shape={renderAttendanceBar} maxBarSize={26} animationDuration={700} animationEasing="ease-out" />
          </BarChart>
        ) : (
          <AreaChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="payrollGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.32} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--dash-grid)" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={(v) => formatShortDate(v)}
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={{ stroke: 'var(--dash-grid)' }}
              tickLine={false}
              tickMargin={8}
              minTickGap={22}
            />
            <YAxis
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`}
            />
            <Tooltip content={<AnalyticsTooltip mode={mode} />} />
            <Area
              type="monotone"
              dataKey="payroll"
              name={isEmployee ? 'Daily Earnings' : 'Daily Payroll'}
              stroke="#10b981"
              strokeWidth={2.25}
              fill="url(#payrollGradient)"
              dot={data.length === 1 ? { r: 4, fill: '#10b981', strokeWidth: 2, stroke: '#fff' } : false}
              activeDot={{ r: 5, fill: '#10b981', strokeWidth: 2, stroke: '#fff' }}
              animationDuration={600}
              animationEasing="ease-out"
            />
          </AreaChart>
        )}
      </ResponsiveContainer>
    </div>
  );
};

export const DistributionDonut = ({ data, centerLabel, centerValue }) => {
  const nonZero = (data || []).filter((d) => d.value > 0);

  if (nonZero.length === 0) {
    return (
      <div className="donut-empty">
        <span>No records in period</span>
      </div>
    );
  }

  return (
    <div className="donut-chart-box">
      <ResponsiveContainer width="100%" height={190}>
        <PieChart>
          <Pie
            data={nonZero}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={56}
            outerRadius={78}
            paddingAngle={3}
            cornerRadius={4}
            stroke="none"
            animationBegin={80}
            animationDuration={620}
            animationEasing="ease-out"
          >
            {nonZero.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip
            formatter={(value, name) => [`${value}`, name]}
            contentStyle={{
              backgroundColor: 'var(--dash-tooltip-bg)',
              border: '1px solid var(--dash-border)',
              borderRadius: '10px',
              fontSize: '12px',
              color: 'var(--text-main)',
              boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
            }}
            itemStyle={{ color: 'var(--text-main)' }}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="donut-center-overlay">
        <span className="donut-center-value">{centerValue}</span>
        <span className="donut-center-label">{centerLabel}</span>
      </div>
    </div>
  );
};

const renderLeaveYAxisTick = ({ y, payload }) => {
  const label = String(payload?.value || '');
  const display = label.length > 18 ? `${label.slice(0, 17)}…` : label;
  return (
    <text
      x={0}
      y={y}
      dy={4}
      textAnchor="start"
      fill="var(--text-main)"
      fontSize={11.5}
      fontWeight={500}
    >
      {display}
    </text>
  );
};

export const LeaveBreakdownChart = ({ data }) => {
  if (!data || data.length === 0) {
    return (
      <div className="chart-empty-state compact">
        <span>No leave requests logged yet.</span>
      </div>
    );
  }

  const maxLabelLen = data.reduce((max, item) => Math.max(max, String(item.type || '').length), 0);
  const yAxisWidth = Math.min(132, Math.max(68, Math.round(maxLabelLen * 6.8) + 14));
  const chartHeight = Math.max(145, Math.min(210, data.length * 48 + 32));

  return (
    <div className="leave-chart-wrap">
      <ResponsiveContainer width="100%" height={chartHeight}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--dash-grid)" horizontal={false} />
          <XAxis
            type="number"
            tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            allowDecimals={false}
          />
          <YAxis
            type="category"
            dataKey="type"
            width={yAxisWidth}
            tick={renderLeaveYAxisTick}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: 'var(--dash-hover)' }}
            contentStyle={{
              backgroundColor: 'var(--dash-tooltip-bg)',
              border: '1px solid var(--dash-border)',
              borderRadius: '10px',
              fontSize: '12px',
              color: 'var(--text-main)',
            }}
          />
          <Bar dataKey="approved" name="Approved" stackId="lv" fill="#10b981" barSize={14} radius={[0, 0, 0, 0]} animationDuration={550} animationEasing="ease-out" />
          <Bar dataKey="pending" name="Pending" stackId="lv" fill="#f59e0b" barSize={14} radius={[0, 4, 4, 0]} animationDuration={650} animationEasing="ease-out" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

export const ActivityPulseChart = ({
  data,
  color = '#6366f1',
  seriesLabel = 'System Activity',
  unit = 'events',
}) => {
  if (!data || data.length === 0) {
    return (
      <div className="chart-empty-state compact">
        <span>No activity recorded.</span>
      </div>
    );
  }

  return (
    <div className="activity-mini-chart">
      <ResponsiveContainer width="100%" height={92}>
        <BarChart data={data} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
          <XAxis
            dataKey="label"
            tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: 'var(--dash-hover)' }}
            formatter={(value) => [`${value} ${unit}`, seriesLabel]}
            contentStyle={{
              backgroundColor: 'var(--dash-tooltip-bg)',
              border: '1px solid var(--dash-border)',
              borderRadius: '8px',
              fontSize: '11px',
              color: 'var(--text-main)',
            }}
          />
          <Bar dataKey="count" fill={color} radius={[4, 4, 0, 0]} maxBarSize={22} animationDuration={520} animationEasing="ease-out" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};
