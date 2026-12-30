import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const WEEKDAY_ABBR = ['TH', 'FR', 'SA', 'SU', 'MO', 'TU', 'WE'];
const JS_DAY_TO_THU_INDEX = [3, 4, 5, 6, 0, 1, 2]; // Sun=3, Mon=4, Tue=5, Wed=6, Thu=0, Fri=1, Sat=2

const pad2 = (n) => String(n).padStart(2, '0');

export const parseLocalDate = (dateStr) => {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const formatDateYMD = (dateObj) => {
  return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
};

export const formatShortDate = (dateStr) => {
  if (!dateStr) return '';
  const d = parseLocalDate(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
};

export const formatDayMonth = (dateStr) => {
  if (!dateStr) return '';
  const d = parseLocalDate(dateStr);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

export const getThursdayStartStr = (dateStrOrObj = new Date()) => {
  const d = typeof dateStrOrObj === 'string' ? parseLocalDate(dateStrOrObj) : new Date(dateStrOrObj);
  const diff = (d.getDay() + 7 - 4) % 7;
  d.setDate(d.getDate() - diff);
  return formatDateYMD(d);
};

export const resolvePeriodRange = (periodType, values) => {
  const { weekStr, monthStr, dayStr, rangeStart, rangeEnd } = values;

  if (periodType === 'week') {
    const startStr = weekStr || getThursdayStartStr();
    const startObj = parseLocalDate(startStr);
    const endObj = new Date(startObj);
    endObj.setDate(startObj.getDate() + 6);
    const endStr = formatDateYMD(endObj);
    return {
      startStr,
      endStr,
      label: `${formatShortDate(startStr)} – ${formatShortDate(endStr)}`,
      fileSlug: `week_${startStr}_to_${endStr}`,
    };
  }

  if (periodType === 'month') {
    const val = monthStr || formatDateYMD(new Date()).slice(0, 7);
    const [year, month] = val.split('-').map(Number);
    const startStr = `${year}-${pad2(month)}-01`;
    const lastDay = new Date(year, month, 0).getDate();
    const endStr = `${year}-${pad2(month)}-${pad2(lastDay)}`;
    const monthLabel = new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    return {
      startStr,
      endStr,
      label: monthLabel,
      fileSlug: `month_${val}`,
    };
  }

  if (periodType === 'day') {
    const val = dayStr || formatDateYMD(new Date());
    return {
      startStr: val,
      endStr: val,
      label: formatShortDate(val),
      fileSlug: `day_${val}`,
    };
  }

  // range
  let s = rangeStart || getThursdayStartStr();
  let e = rangeEnd || s;
  if (e < s) {
    const tmp = s;
    s = e;
    e = tmp;
  }
  return {
    startStr: s,
    endStr: e,
    label: `${formatShortDate(s)} – ${formatShortDate(e)}`,
    fileSlug: `range_${s}_to_${e}`,
  };
};

/**
 * Splits [startStr, endStr] into Thursday-to-Wednesday week blocks.
 * Days outside [startStr, endStr] are flagged `inRange: false` so no out-of-range data leaks.
 */
export const buildThuWedWeeks = (startStr, endStr) => {
  const start = parseLocalDate(startStr);
  const end = parseLocalDate(endStr);

  // Snap cursor back to the Thursday on or before `start`
  const cursor = new Date(start);
  const diff = (cursor.getDay() + 7 - 4) % 7;
  cursor.setDate(cursor.getDate() - diff);

  const weeks = [];
  while (cursor <= end) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(cursor);
      d.setDate(cursor.getDate() + i);
      const dateStr = formatDateYMD(d);
      const inRange = dateStr >= startStr && dateStr <= endStr;
      days.push({
        abbr: WEEKDAY_ABBR[i],
        dateStr,
        dayNum: d.getDate(),
        shortLabel: formatDayMonth(dateStr),
        inRange,
      });
    }
    const inRangeDays = days.filter((d) => d.inRange);
    const labelStart = inRangeDays[0]?.dateStr || days[0].dateStr;
    const labelEnd = inRangeDays[inRangeDays.length - 1]?.dateStr || days[6].dateStr;
    weeks.push({
      weekStart: days[0].dateStr,
      weekEnd: days[6].dateStr,
      label: labelStart === labelEnd
        ? formatShortDate(labelStart)
        : `${formatShortDate(labelStart)} – ${formatShortDate(labelEnd)}`,
      days,
    });
    cursor.setDate(cursor.getDate() + 7);
  }
  return weeks;
};

/**
 * Computes raw and display hours for a single employee on a single date,
 * matching AdminDtrPage's periodSummary rule (non-Absent total_hours sum).
 */
const getDailyHours = (recordsByEmpDate, empId, dateStr) => {
  const key = `${empId}|${dateStr}`;
  return recordsByEmpDate.get(key) || 0;
};

const roundValue = (val, roundingMode) => {
  if (roundingMode === 'round') {
    return Math.round(val);
  }
  return Math.round(val * 100) / 100;
};

export const formatHourCell = (val, roundingMode, hasRecord) => {
  if (!hasRecord || val === null || val === undefined) return '';
  if (val === 0) return '';
  if (roundingMode === 'round') return String(Math.round(val));
  return Number.isInteger(val) ? `${val}.00` : val.toFixed(2);
};

export const formatTotalCell = (val, roundingMode) => {
  const safe = Number.isFinite(val) ? val : 0;
  if (roundingMode === 'round') return String(Math.round(safe));
  return safe.toFixed(2);
};

/**
 * Builds the structured hours summary dataset used by both Excel and PDF exporters
 * (and optionally by UI previews).
 */
export const buildHoursSummaryData = ({
  employees,
  records,
  periodType,
  periodValues,
  employeeTypeFilter = 'all',
  selectedEmployeeIds = ['all'],
  roundingMode = 'round',
}) => {
  const period = resolvePeriodRange(periodType, periodValues);

  // Filter employees strictly by active status, type filter, and selected IDs
  const filteredEmployees = (employees || []).filter((emp) => {
    if (emp.is_active !== undefined && parseInt(emp.is_active, 10) === 0) return false;
    const empType = emp.employee_type || 'Timed';
    if (employeeTypeFilter !== 'all' && empType !== employeeTypeFilter) return false;
    if (!selectedEmployeeIds.includes('all') && !selectedEmployeeIds.includes(String(emp.id))) {
      return false;
    }
    return true;
  });

  // Pre-index records by `${user_id}|${date}` for fast O(1) lookup
  const recordsByEmpDate = new Map();
  (records || []).forEach((r) => {
    if (!r || !r.date || r.status === 'Absent') return;
    if (r.date < period.startStr || r.date > period.endStr) return;
    const h = parseFloat(r.total_hours) || 0;
    if (h <= 0) return;
    const key = `${r.user_id}|${r.date}`;
    recordsByEmpDate.set(key, (recordsByEmpDate.get(key) || 0) + h);
  });

  // Determine columns based on periodType
  const isSingleDay = periodType === 'day';
  let weeks = [];
  if (isSingleDay) {
    const d = parseLocalDate(period.startStr);
    const abbr = WEEKDAY_ABBR[JS_DAY_TO_THU_INDEX[d.getDay()]];
    weeks = [
      {
        weekStart: period.startStr,
        weekEnd: period.startStr,
        label: period.label,
        days: [
          {
            abbr,
            dateStr: period.startStr,
            dayNum: d.getDate(),
            shortLabel: formatDayMonth(period.startStr),
            inRange: true,
          },
        ],
      },
    ];
  } else {
    weeks = buildThuWedWeeks(period.startStr, period.endStr);
  }

  // Build row matrices per week
  const weekBlocks = weeks.map((week) => {
    const columnTotals = week.days.map(() => 0);
    let blockGrandTotal = 0;

    const rows = filteredEmployees.map((emp) => {
      let rowTotal = 0;
      const dayValues = week.days.map((day, idx) => {
        if (!day.inRange) return { raw: 0, value: null, hasLog: false, inRange: false };
        const raw = getDailyHours(recordsByEmpDate, emp.id, day.dateStr);
        if (raw <= 0) return { raw: 0, value: null, hasLog: false, inRange: true };
        const value = roundValue(raw, roundingMode);
        rowTotal += value;
        columnTotals[idx] += value;
        return { raw, value, hasLog: true, inRange: true };
      });
      rowTotal = roundValue(rowTotal, roundingMode);
      blockGrandTotal += rowTotal;

      return {
        empId: emp.id,
        fullName: emp.full_name || 'Unknown',
        employeeType: emp.employee_type || 'Timed',
        dayValues,
        total: rowTotal,
      };
    });

    return {
      ...week,
      rows,
      columnTotals: columnTotals.map((t) => roundValue(t, roundingMode)),
      grandTotal: roundValue(blockGrandTotal, roundingMode),
    };
  });

  // Build overall summary across all weeks (useful for month / range with multiple weeks)
  const overallTotals = filteredEmployees.map((emp, empIdx) => {
    const perWeek = weekBlocks.map((wb) => wb.rows[empIdx]?.total || 0);
    const grandTotal = roundValue(
      perWeek.reduce((sum, v) => sum + v, 0),
      roundingMode
    );
    return {
      empId: emp.id,
      fullName: emp.full_name || 'Unknown',
      employeeType: emp.employee_type || 'Timed',
      perWeek,
      grandTotal,
    };
  });

  const overallGrandTotal = roundValue(
    overallTotals.reduce((sum, r) => sum + r.grandTotal, 0),
    roundingMode
  );

  return {
    period,
    periodType,
    isSingleDay,
    isMultiWeek: weekBlocks.length > 1,
    employeeTypeFilter,
    roundingMode,
    employees: filteredEmployees,
    weekBlocks,
    overallTotals,
    overallGrandTotal,
  };
};

const getExcelColLetter = (colNumber) => {
  let num = colNumber;
  let letter = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    num = Math.floor((num - 1) / 26);
  }
  return letter;
};

const thinBorder = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const headerBorder = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'medium', color: { argb: 'FF1E293B' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const totalRowBorder = {
  top: { style: 'medium', color: { argb: 'FF1E293B' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'double', color: { argb: 'FF1E293B' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

export const exportHoursSummaryExcel = async (summaryData) => {
  const {
    period,
    isMultiWeek,
    employeeTypeFilter,
    roundingMode,
    weekBlocks,
    overallTotals,
  } = summaryData;

  const numFormat = roundingMode === 'round' ? '0' : '0.00';
  const typeLabel = employeeTypeFilter === 'all' ? 'All Employees (Timed & Fixed)' : `${employeeTypeFilter} Employees`;
  const modeLabel = roundingMode === 'round' ? 'Round Off (Whole Hours)' : 'Raw (Decimal Hours)';
  const generatedAt = new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'DTR Attendance System';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Hours Summary', {
    pageSetup: {
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 },
    },
  });

  const maxDayCols = Math.max(...weekBlocks.map((wb) => wb.days.length), 1);
  const totalCols = Math.max(maxDayCols + 2, isMultiWeek ? weekBlocks.length + 2 : 0);

  // Title
  const titleRow = sheet.addRow(['HOURS SUMMARY REPORT']);
  sheet.mergeCells(titleRow.number, 1, titleRow.number, totalCols);
  titleRow.getCell(1).font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FF0F172A' } };
  titleRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
  titleRow.height = 26;

  // Subtitle
  const metaRow = sheet.addRow([`Period: ${period.label}   |   Type: ${typeLabel}   |   Mode: ${modeLabel}`]);
  sheet.mergeCells(metaRow.number, 1, metaRow.number, totalCols);
  metaRow.getCell(1).font = { name: 'Calibri', size: 9.5, color: { argb: 'FF475569' } };
  metaRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
  metaRow.height = 18;

  const genRow = sheet.addRow([`Generated: ${generatedAt}`]);
  sheet.mergeCells(genRow.number, 1, genRow.number, totalCols);
  genRow.getCell(1).font = { name: 'Calibri', size: 8.5, italic: true, color: { argb: 'FF94A3B8' } };
  genRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
  genRow.height = 16;

  sheet.addRow([]);

  // Track where each week's TOT column sits so Overall Summary can reference it with formulas
  const weekTotRefs = [];

  weekBlocks.forEach((wb, wbIdx) => {
    const colCount = wb.days.length + 2;

    if (isMultiWeek) {
      const labelRow = sheet.addRow([`Week ${wbIdx + 1}: ${wb.label}`]);
      sheet.mergeCells(labelRow.number, 1, labelRow.number, colCount);
      const cell = labelRow.getCell(1);
      cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF1D4ED8' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFBFDBFE' } },
        left: { style: 'medium', color: { argb: 'FF2563EB' } },
        bottom: { style: 'thin', color: { argb: 'FFBFDBFE' } },
        right: { style: 'thin', color: { argb: 'FFBFDBFE' } },
      };
      labelRow.height = 20;
    }

    // Header Row: Employee | TH \n 24 | FR \n 25 | ... | TOT
    const headers = [
      'EMPLOYEE',
      ...wb.days.map((d) => `${d.abbr}\n${d.shortLabel}`),
      'TOT',
    ];
    const hdrRow = sheet.addRow(headers);
    hdrRow.height = 30;
    for (let c = 1; c <= colCount; c++) {
      const cell = hdrRow.getCell(c);
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.alignment = {
        horizontal: c === 1 ? 'left' : 'center',
        vertical: 'middle',
        wrapText: true,
      };
      cell.border = headerBorder;
    }

    const firstDataRowNum = hdrRow.number + 1;
    const totColNum = colCount;
    const totColLetter = getExcelColLetter(totColNum);
    const firstDayColLetter = getExcelColLetter(2);
    const lastDayColLetter = getExcelColLetter(wb.days.length + 1);
    const empTotRefs = [];

    wb.rows.forEach((empRow, rIdx) => {
      const values = [
        empRow.fullName,
        ...empRow.dayValues.map((dv) => (dv.hasLog && dv.value !== null && dv.value !== 0 ? dv.value : null)),
        null, // formula filled below
      ];
      const row = sheet.addRow(values);
      row.height = 20;
      const isZebra = rIdx % 2 === 1;

      for (let c = 1; c <= colCount; c++) {
        const cell = row.getCell(c);
        cell.border = thinBorder;
        if (c === 1) {
          cell.font = { name: 'Calibri', size: 10, bold: false, color: { argb: 'FF0F172A' } };
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
          if (isZebra) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } };
        } else if (c === totColNum) {
          cell.value = {
            formula: `SUM(${firstDayColLetter}${row.number}:${lastDayColLetter}${row.number})`,
            result: empRow.total,
          };
          cell.numFmt = numFormat;
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        } else {
          const dv = empRow.dayValues[c - 2];
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1E293B' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          cell.numFmt = numFormat;
          if (!dv.inRange) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
          } else if (isZebra) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } };
          }
        }
      }
      empTotRefs.push(`${totColLetter}${row.number}`);
    });

    weekTotRefs.push(empTotRefs);

    // Bottom TOTAL row
    const lastDataRowNum = firstDataRowNum + wb.rows.length - 1;
    const totalValues = ['TOTAL'];
    const totalRow = sheet.addRow(totalValues);
    totalRow.height = 22;

    for (let c = 1; c <= colCount; c++) {
      const cell = totalRow.getCell(c);
      cell.border = totalRowBorder;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      if (c === 1) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      } else {
        const colLetter = getExcelColLetter(c);
        const expectedResult = c === totColNum ? wb.grandTotal : (wb.columnTotals[c - 2] || 0);
        if (wb.rows.length > 0) {
          cell.value = {
            formula: `SUM(${colLetter}${firstDataRowNum}:${colLetter}${lastDataRowNum})`,
            result: expectedResult,
          };
        } else {
          cell.value = 0;
        }
        cell.numFmt = numFormat;
        cell.font = {
          name: 'Calibri',
          size: 10,
          bold: true,
          color: { argb: c === totColNum ? 'FF1D4ED8' : 'FF0F172A' },
        };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      }
    }

    sheet.addRow([]);
  });

  // Overall Period Summary Table when multiple weeks are included
  if (isMultiWeek && overallTotals.length > 0) {
    const sumColCount = weekBlocks.length + 2;
    const sumTitleRow = sheet.addRow(['OVERALL PERIOD SUMMARY']);
    sheet.mergeCells(sumTitleRow.number, 1, sumTitleRow.number, sumColCount);
    const stCell = sumTitleRow.getCell(1);
    stCell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
    stCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    stCell.alignment = { horizontal: 'left', vertical: 'middle' };
    sumTitleRow.height = 22;

    const sumHeaders = [
      'EMPLOYEE',
      ...weekBlocks.map((wb, idx) => `WK ${idx + 1}\n${wb.days.filter((d) => d.inRange)[0]?.shortLabel || ''}`),
      'GRAND TOT',
    ];
    const sumHdrRow = sheet.addRow(sumHeaders);
    sumHdrRow.height = 28;
    for (let c = 1; c <= sumColCount; c++) {
      const cell = sumHdrRow.getCell(c);
      cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1E293B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      cell.alignment = { horizontal: c === 1 ? 'left' : 'center', vertical: 'middle', wrapText: true };
      cell.border = headerBorder;
    }

    const sumFirstRow = sumHdrRow.number + 1;
    const firstWkCol = getExcelColLetter(2);
    const lastWkCol = getExcelColLetter(weekBlocks.length + 1);

    overallTotals.forEach((empSum, rIdx) => {
      const row = sheet.addRow([empSum.fullName]);
      row.height = 20;
      const isZebra = rIdx % 2 === 1;

      for (let c = 1; c <= sumColCount; c++) {
        const cell = row.getCell(c);
        cell.border = thinBorder;
        if (c === 1) {
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
          if (isZebra) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } };
        } else if (c === sumColCount) {
          cell.value = {
            formula: `SUM(${firstWkCol}${row.number}:${lastWkCol}${row.number})`,
            result: empSum.grandTotal,
          };
          cell.numFmt = numFormat;
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1D4ED8' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        } else {
          const ref = weekTotRefs[c - 2]?.[rIdx];
          cell.value = ref
            ? { formula: ref, result: empSum.perWeek[c - 2] || 0 }
            : (empSum.perWeek[c - 2] || 0);
          cell.numFmt = numFormat;
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1E293B' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          if (isZebra) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } };
        }
      }
    });

    const sumLastRow = sumFirstRow + overallTotals.length - 1;
    const sumTotalRow = sheet.addRow(['TOTAL']);
    sumTotalRow.height = 22;
    for (let c = 1; c <= sumColCount; c++) {
      const cell = sumTotalRow.getCell(c);
      cell.border = totalRowBorder;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      if (c === 1) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      } else {
        const colLetter = getExcelColLetter(c);
        cell.value = {
          formula: `SUM(${colLetter}${sumFirstRow}:${colLetter}${sumLastRow})`,
          result: c === sumColCount
            ? summaryData.overallGrandTotal
            : (weekBlocks[c - 2]?.grandTotal || 0),
        };
        cell.numFmt = numFormat;
        cell.font = {
          name: 'Calibri',
          size: 10,
          bold: true,
          color: { argb: c === sumColCount ? 'FF1D4ED8' : 'FF0F172A' },
        };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      }
    }
  }

  // Column widths
  sheet.getColumn(1).width = 28;
  for (let c = 2; c <= totalCols; c++) {
    sheet.getColumn(c).width = 11;
  }

  // Download file
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `hours_summary_${period.fileSlug}_${employeeTypeFilter}_${roundingMode}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const exportHoursSummaryPDF = (summaryData) => {
  const {
    period,
    isMultiWeek,
    employeeTypeFilter,
    roundingMode,
    weekBlocks,
    overallTotals,
    overallGrandTotal,
  } = summaryData;

  const isWideSummary = isMultiWeek && weekBlocks.length > 6;
  const doc = new jsPDF({
    orientation: isWideSummary ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const typeLabel = employeeTypeFilter === 'all' ? 'All Employees (Timed & Fixed)' : `${employeeTypeFilter} Employees`;
  const modeLabel = roundingMode === 'round' ? 'Round Off (Whole Hours)' : 'Raw (Decimal Hours)';
  const generatedAt = new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

  // Title header
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('HOURS SUMMARY REPORT', pageWidth / 2, 16, { align: 'center' });

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(`Period: ${period.label}   |   ${typeLabel}   |   Mode: ${modeLabel}`, pageWidth / 2, 22, { align: 'center' });

  let currentY = 28;

  weekBlocks.forEach((wb, wbIdx) => {
    if (isMultiWeek) {
      if (currentY > pageHeight - 45) {
        doc.addPage();
        currentY = 18;
      }
      doc.setFontSize(9.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(29, 78, 216);
      doc.text(`Week ${wbIdx + 1}: ${wb.label}`, 14, currentY);
      currentY += 3;
    }

    const head = [[
      { content: 'EMPLOYEE', styles: { halign: 'left' } },
      ...wb.days.map((d) => ({ content: `${d.abbr}\n${d.shortLabel}`, styles: { halign: 'center' } })),
      { content: 'TOT', styles: { halign: 'center' } },
    ]];

    const body = wb.rows.map((empRow) => [
      empRow.fullName,
      ...empRow.dayValues.map((dv) => {
        if (!dv.inRange) return { content: '', styles: { fillColor: [241, 245, 249] } };
        return formatHourCell(dv.value, roundingMode, dv.hasLog);
      }),
      {
        content: formatTotalCell(empRow.total, roundingMode),
        styles: { fontStyle: 'bold', fillColor: [248, 250, 252], textColor: [15, 23, 42] },
      },
    ]);

    body.push([
      { content: 'TOTAL', styles: { fontStyle: 'bold', fillColor: [241, 245, 249], halign: 'left' } },
      ...wb.columnTotals.map((t) => ({
        content: t > 0 ? formatTotalCell(t, roundingMode) : '',
        styles: { fontStyle: 'bold', fillColor: [241, 245, 249], halign: 'center' },
      })),
      {
        content: formatTotalCell(wb.grandTotal, roundingMode),
        styles: { fontStyle: 'bold', fillColor: [239, 246, 255], textColor: [29, 78, 216], halign: 'center' },
      },
    ]);

    const columnStyles = { 0: { cellWidth: 52, halign: 'left' } };
    for (let i = 1; i <= wb.days.length; i++) {
      columnStyles[i] = { halign: 'center' };
    }
    columnStyles[wb.days.length + 1] = { halign: 'center', fontStyle: 'bold' };

    autoTable(doc, {
      startY: currentY,
      head,
      body,
      theme: 'grid',
      margin: { left: 14, right: 14 },
      styles: {
        fontSize: 9,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
        lineColor: [203, 213, 225],
        lineWidth: 0.25,
        valign: 'middle',
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        fontSize: 8.5,
        lineColor: [30, 41, 59],
        lineWidth: { top: 0.25, left: 0.25, right: 0.25, bottom: 0.6 },
      },
      columnStyles,
    });

    currentY = (doc.lastAutoTable?.finalY || currentY) + 9;
  });

  if (isMultiWeek && overallTotals.length > 0) {
    if (currentY > pageHeight - 45) {
      doc.addPage();
      currentY = 18;
    }
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('OVERALL PERIOD SUMMARY', 14, currentY);
    currentY += 3;

    const sumHead = [[
      { content: 'EMPLOYEE', styles: { halign: 'left' } },
      ...weekBlocks.map((wb, idx) => ({
        content: `WK ${idx + 1}\n${wb.days.filter((d) => d.inRange)[0]?.shortLabel || ''}`,
        styles: { halign: 'center' },
      })),
      { content: 'GRAND TOT', styles: { halign: 'center' } },
    ]];

    const sumBody = overallTotals.map((empSum) => [
      empSum.fullName,
      ...empSum.perWeek.map((val) => (val > 0 ? formatTotalCell(val, roundingMode) : '')),
      {
        content: formatTotalCell(empSum.grandTotal, roundingMode),
        styles: { fontStyle: 'bold', fillColor: [239, 246, 255], textColor: [29, 78, 216] },
      },
    ]);

    sumBody.push([
      { content: 'TOTAL', styles: { fontStyle: 'bold', fillColor: [226, 232, 240], halign: 'left' } },
      ...weekBlocks.map((wb) => ({
        content: formatTotalCell(wb.grandTotal, roundingMode),
        styles: { fontStyle: 'bold', fillColor: [226, 232, 240], halign: 'center' },
      })),
      {
        content: formatTotalCell(overallGrandTotal, roundingMode),
        styles: { fontStyle: 'bold', fillColor: [219, 234, 254], textColor: [29, 78, 216], halign: 'center' },
      },
    ]);

    const sumColumnStyles = { 0: { cellWidth: 52, halign: 'left' } };
    for (let i = 1; i <= weekBlocks.length + 1; i++) {
      sumColumnStyles[i] = { halign: 'center' };
    }

    autoTable(doc, {
      startY: currentY,
      head: sumHead,
      body: sumBody,
      theme: 'grid',
      margin: { left: 14, right: 14 },
      styles: {
        fontSize: 9,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
        lineColor: [203, 213, 225],
        lineWidth: 0.25,
        valign: 'middle',
      },
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.5,
      },
      columnStyles: sumColumnStyles,
    });
  }

  // Page footers
  const pageCount = doc.internal.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(148, 163, 184);
    doc.text(`Generated: ${generatedAt}`, 14, pageHeight - 8);
    doc.text(`Page ${p} of ${pageCount}`, pageWidth - 14, pageHeight - 8, { align: 'right' });
  }

  doc.save(`hours_summary_${period.fileSlug}_${employeeTypeFilter}_${roundingMode}.pdf`);
};
