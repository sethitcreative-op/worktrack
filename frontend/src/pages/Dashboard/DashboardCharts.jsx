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

export const KpiSparkline = ({ data, dataKey, color, gradientId }) => {
  if (!data || data.length === 0) {
    return <div className="kpi-sparkline-empty" />;
  }

  return (
    <div className="kpi-sparkline">
      <ResponsiveContainer width="100%" height={38}>
        <AreaChart data={data} margin={{ top: 3, right: 2, left: 2, bottom: 2 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.28} />
              <stop offset="100%" stopColor={color} stopOpacity={0.0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey={dataKey}
            stroke={color}
            strokeWidth={1.75}
            fill={`url(#${gradientId})`}
            isAnimationActive={true}
            animationDuration={550}
            animationEasing="ease-out"
            dot={data.length === 1 ? { r: 2.5, fill: color, strokeWidth: 0 } : false}
          />
        </AreaChart>
      </ResponsiveContainer>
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
          return (
            <div key={entry.dataKey} className="dash-tooltip-row">
              <span className="dash-tooltip-label">
                <span className="dash-tooltip-dot" style={{ backgroundColor: entry.color }} />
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
          <BarChart data={data} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--dash-grid)" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={formatShortDate}
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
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
              fill="#3b82f6"
              radius={[0, 0, 4, 4]}
              maxBarSize={26}
              animationDuration={550}
              animationEasing="ease-out"
            />
            <Bar
              dataKey="overtimeHours"
              name="Overtime Hours"
              stackId="hours"
              fill="#f59e0b"
              radius={[4, 4, 0, 0]}
              maxBarSize={26}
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
              tickFormatter={formatShortDate}
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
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
          <BarChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--dash-grid)" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={formatShortDate}
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              minTickGap={22}
            />
            <YAxis
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              allowDecimals={false}
            />
            <Tooltip content={<AnalyticsTooltip mode={mode} />} cursor={{ fill: 'var(--dash-hover)' }} />
            <Bar dataKey="presentCount" name="Present" stackId="att" fill="#10b981" maxBarSize={24} animationDuration={550} animationEasing="ease-out" />
            <Bar dataKey="leaveCount" name="On Leave" stackId="att" fill="#8b5cf6" maxBarSize={24} animationDuration={600} animationEasing="ease-out" />
            <Bar dataKey="missingCount" name="Missing Timeout" stackId="att" fill="#f59e0b" maxBarSize={24} animationDuration={650} animationEasing="ease-out" />
            <Bar
              dataKey="absentCount"
              name="Absent"
              stackId="att"
              fill="#ef4444"
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
              animationDuration={700}
              animationEasing="ease-out"
            />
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
              tickFormatter={formatShortDate}
              tick={{ fill: 'var(--dash-axis-text, #94a3b8)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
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
