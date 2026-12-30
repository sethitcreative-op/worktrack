import React, { useState, useEffect, useMemo, useCallback } from 'react';
import axios from 'axios';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useNotification } from '../../context/NotificationContext';
import {
  Check,
  X,
  Calendar as CalendarIcon,
  List,
  Pencil,
  Trash2,
  Users,
  Clock,
  Award,
  Search,
  Eye,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  FileText,
} from 'lucide-react';
import API_BASE from '../../config/api';
import { toCsvRow } from '../../utils/csv';
import { logSystemAction } from '../../utils/logger';
import './LeaveManagement.css';

const LEAVE_TYPES = ['Leave', 'Sick Leave', 'Emergency Leave', 'Maternity Leave', 'Paternity Leave', 'Other'];

const formatDays = (val) => {
  const num = Number(val) || 0;
  const rounded = Math.round(num * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
};

const getInitials = (name = '') => {
  const trimmed = String(name).trim();
  if (!trimmed) return 'U';
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
};

const resolveProfilePictureUrl = (pic) => {
  if (!pic) return null;
  if (pic.startsWith('http') || pic.startsWith('data:image')) return pic;
  if (pic.startsWith('img/')) return `/${pic}`;
  return `${API_BASE.replace('/api', '')}/${pic}`;
};

const LeaveManagement = () => {
  const [requests, setRequests] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [viewMode, setViewMode] = useState('list'); // 'list', 'calendar', 'summary', or 'credits'
  const [year, setYear] = useState(new Date().getFullYear());

  // Credits Report state
  const [creditSearch, setCreditSearch] = useState('');
  const [creditRoleFilter, setCreditRoleFilter] = useState('user'); // 'user' | 'all'
  const [creditStatusFilter, setCreditStatusFilter] = useState('active'); // 'active' | 'all' | 'inactive'
  const [creditBalanceFilter, setCreditBalanceFilter] = useState('all'); // 'all' | 'available' | 'low' | 'exhausted' | 'none'
  const [creditSort, setCreditSort] = useState({ key: 'full_name', direction: 'asc' });
  const [brokenAvatars, setBrokenAvatars] = useState({});
  const [detailModal, setDetailModal] = useState({ open: false, employeeRow: null });
  
  const [actionModal, setActionModal] = useState({ open: false, req: null, action: '' });
  const [remarks, setRemarks] = useState('');

  // Edit modal
  const [editModal, setEditModal] = useState({ open: false, req: null });
  const [editForm, setEditForm] = useState({});

  // Delete modal
  const [deleteModal, setDeleteModal] = useState({ open: false, req: null });
  
  const { addNotification } = useNotification();

  const fetchRequests = useCallback(async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API_BASE}/leaves.php?action=requests&role=admin&source=tracker`);
      if (res.data.status === 'success' && Array.isArray(res.data.data)) {
        setRequests(res.data.data);
      }
    } catch (err) {
      console.error(err);
      addNotification({ type: 'error', message: 'Failed to fetch leave requests' });
    } finally {
      setLoading(false);
    }
  }, [addNotification]);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await axios.get(`${API_BASE}/employees.php?action=list`);
      if (res.data.status === 'success' && Array.isArray(res.data.data)) {
        setUsers(res.data.data);
        setBrokenAvatars({});
      }
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    fetchRequests();
    fetchUsers();
  }, [fetchRequests, fetchUsers]);

  const handleActionSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const payload = {
        action: 'update_status',
        id: actionModal.req.id,
        status: actionModal.action,
        admin_remarks: remarks,
        user_id: actionModal.req.user_id,
        leave_type: actionModal.req.leave_type,
        total_days: actionModal.req.total_days,
        start_date: actionModal.req.start_date
      };
      const res = await axios.put(`${API_BASE}/leaves.php`, payload);
      if (res.data.status === 'success') {
        addNotification({ type: 'success', message: `Request ${actionModal.action} successfully` });
        setActionModal({ open: false, req: null, action: '' });
        setRemarks('');
        fetchRequests();
        fetchUsers();
      } else {
        addNotification({ type: 'error', message: res.data.message || 'Error updating request' });
      }
    } catch (err) {
      console.error(err);
      addNotification({ type: 'error', message: 'Error updating request' });
    } finally {
      setLoading(false);
    }
  };

  // ── Edit ────────────────────────────────────────────────────────────────────
  const openEditModal = (req) => {
    setEditForm({
      leave_type:    req.leave_type,
      start_date:    req.start_date,
      end_date:      req.end_date,
      total_days:    req.total_days,
      reason:        req.reason,
      status:        req.status,
      admin_remarks: req.admin_remarks || ''
    });
    setEditModal({ open: true, req });
  };

  const handleEditChange = (e) => {
    const { name, value } = e.target;
    setEditForm(prev => {
      const updated = { ...prev, [name]: value };
      if ((name === 'start_date' || name === 'end_date') && updated.start_date && updated.end_date) {
        const s = new Date(updated.start_date);
        const en = new Date(updated.end_date);
        const diff = Math.round((en - s) / (1000 * 60 * 60 * 24)) + 1;
        updated.total_days = diff > 0 ? diff : 1;
      }
      return updated;
    });
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const payload = {
        action: 'update_request',
        id: editModal.req.id,
        user_id: editModal.req.user_id,
        ...editForm
      };
      const res = await axios.put(`${API_BASE}/leaves.php`, payload);
      if (res.data.status === 'success') {
        addNotification({ type: 'success', message: 'Leave request updated successfully' });
        setEditModal({ open: false, req: null });
        fetchRequests();
        fetchUsers();
      } else {
        addNotification({ type: 'error', message: res.data.message || 'Error updating request' });
      }
    } catch (err) {
      console.error(err);
      addNotification({ type: 'error', message: 'Error updating request' });
    } finally {
      setLoading(false);
    }
  };

  // ── Delete ──────────────────────────────────────────────────────────────────
  const handleDeleteConfirm = async () => {
    setLoading(true);
    try {
      const res = await axios.delete(`${API_BASE}/leaves.php?id=${deleteModal.req.id}&action=soft_delete`);
      if (res.data.status === 'success') {
        addNotification({ type: 'success', message: 'Leave request deleted successfully' });
        setDeleteModal({ open: false, req: null });
        fetchRequests();
        fetchUsers();
      } else {
        addNotification({ type: 'error', message: res.data.message || 'Error deleting request' });
      }
    } catch (err) {
      console.error(err);
      addNotification({ type: 'error', message: 'Error deleting request' });
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'approved': return (
        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: '#10b981', color: '#fff', width: '28px', height: '28px', borderRadius: '50%', boxShadow: '0 2px 4px rgba(16, 185, 129, 0.3)' }} title="Approved">
          <Check size={16} strokeWidth={3} />
        </span>
      );
      case 'rejected': return (
        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: '#ef4444', color: '#fff', width: '28px', height: '28px', borderRadius: '50%', boxShadow: '0 2px 4px rgba(239, 68, 68, 0.3)' }} title="Rejected">
          <X size={16} strokeWidth={3} />
        </span>
      );
      case 'cancelled':
      case 'canceled': return (
        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: '#64748b', color: '#fff', width: '28px', height: '28px', borderRadius: '50%', boxShadow: '0 2px 4px rgba(100, 116, 139, 0.3)' }} title="Cancelled">
          <X size={16} strokeWidth={3} />
        </span>
      );
      case 'pending': default: return (
        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: '#f59e0b', color: '#fff', width: '28px', height: '28px', borderRadius: '50%', boxShadow: '0 2px 4px rgba(245, 158, 11, 0.3)' }} title="Pending">
          <Clock size={16} strokeWidth={2.5} />
        </span>
      );
    }
  };

  const filteredRequests = employeeFilter 
    ? requests.filter(req => req.user_id.toString() === employeeFilter)
    : requests;

  const formatDate = (dateStr) => {
    if (!dateStr) return '';
    const dateOnly = dateStr.split(' ')[0];
    const [y, m, d] = dateOnly.split('-');
    return new Date(y, m - 1, d).toLocaleDateString();
  };

  // ── Remaining Leave Credits Report data ───────────────────────────────────
  const allCreditRows = useMemo(() => {
    const yearStr = String(year);
    const reqsByUser = new Map();

    requests.forEach((req) => {
      if (!req.start_date || !String(req.start_date).startsWith(yearStr)) return;
      const uid = String(req.user_id);
      if (!reqsByUser.has(uid)) {
        reqsByUser.set(uid, []);
      }
      reqsByUser.get(uid).push(req);
    });

    return users.map((emp) => {
      const uid = String(emp.id);
      const empYearRequests = reqsByUser.get(uid) || [];

      let usedDays = 0;
      let pendingDays = 0;
      const usedByType = {};

      empYearRequests.forEach((req) => {
        const days = Number(req.total_days) || 0;
        if (req.status === 'approved') {
          usedDays += days;
          const lt = req.leave_type || 'Other';
          usedByType[lt] = (usedByType[lt] || 0) + days;
        } else if (req.status === 'pending') {
          pendingDays += days;
        }
      });

      const allocated = Number(emp.leave_credits) || 0;
      const rawRemaining = allocated - usedDays;
      const remaining = Math.max(0, rawRemaining);
      const overused = rawRemaining < 0 ? Math.abs(rawRemaining) : 0;
      const remainingPct = allocated > 0
        ? Math.max(0, Math.min(100, Math.round((remaining / allocated) * 100)))
        : 0;
      const utilizationPct = allocated > 0
        ? Math.min(100, Math.round((usedDays / allocated) * 100))
        : (usedDays > 0 ? 100 : 0);

      let creditStatus;
      if (overused > 0) {
        creditStatus = { key: 'exhausted', label: 'Exceeded', tone: 'exhausted' };
      } else if (allocated <= 0) {
        creditStatus = { key: 'none', label: 'No Credits', tone: 'none' };
      } else if (remaining <= 0) {
        creditStatus = { key: 'exhausted', label: 'Exhausted', tone: 'exhausted' };
      } else if (remaining <= 2 || remainingPct <= 25) {
        creditStatus = { key: 'low', label: 'Low', tone: 'low' };
      } else {
        creditStatus = { key: 'available', label: 'Available', tone: 'available' };
      }

      const breakdownSummary = Object.entries(usedByType)
        .map(([type, days]) => `${type}: ${formatDays(days)}d`)
        .join(' · ');

      return {
        id: emp.id,
        full_name: emp.full_name || emp.username || 'Employee',
        username: emp.username || '',
        role: emp.role || 'user',
        employee_type: emp.employee_type || 'Timed',
        is_active: Number(emp.is_active ?? 1) === 1,
        profile_picture: emp.profile_picture || null,
        allocated,
        usedDays,
        pendingDays,
        remaining,
        overused,
        remainingPct,
        utilizationPct,
        creditStatus,
        usedByType,
        breakdownSummary,
        yearRequests: empYearRequests,
      };
    });
  }, [users, requests, year]);

  const filteredCreditRows = useMemo(() => {
    const query = creditSearch.trim().toLowerCase();

    const filtered = allCreditRows.filter((row) => {
      if (employeeFilter) {
        if (String(row.id) !== String(employeeFilter)) return false;
      } else {
        if (creditRoleFilter === 'user' && row.role === 'admin') {
          return false;
        }
        if (creditStatusFilter === 'active' && !row.is_active) {
          return false;
        }
        if (creditStatusFilter === 'inactive' && row.is_active) {
          return false;
        }
      }
      if (creditBalanceFilter !== 'all' && row.creditStatus.key !== creditBalanceFilter) {
        return false;
      }
      if (query) {
        const empCode = `emp-${String(row.id).padStart(4, '0')}`;
        const matches =
          row.full_name.toLowerCase().includes(query) ||
          row.username.toLowerCase().includes(query) ||
          row.employee_type.toLowerCase().includes(query) ||
          empCode.includes(query);
        if (!matches) return false;
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      const dir = creditSort.direction === 'asc' ? 1 : -1;
      switch (creditSort.key) {
        case 'allocated':
          return (a.allocated - b.allocated) * dir || a.full_name.localeCompare(b.full_name);
        case 'used':
          return (a.usedDays - b.usedDays) * dir || a.full_name.localeCompare(b.full_name);
        case 'pending':
          return (a.pendingDays - b.pendingDays) * dir || a.full_name.localeCompare(b.full_name);
        case 'remaining':
          return (a.remaining - b.remaining) * dir || a.full_name.localeCompare(b.full_name);
        case 'full_name':
        default:
          return a.full_name.localeCompare(b.full_name) * dir;
      }
    });

    return sorted;
  }, [
    allCreditRows,
    employeeFilter,
    creditRoleFilter,
    creditStatusFilter,
    creditBalanceFilter,
    creditSearch,
    creditSort,
  ]);

  const creditReportTotals = useMemo(() => {
    return filteredCreditRows.reduce(
      (acc, row) => {
        acc.count += 1;
        acc.allocated += row.allocated;
        acc.used += row.usedDays;
        acc.pending += row.pendingDays;
        acc.remaining += row.remaining;
        if (row.remaining > 0) acc.withRemainingCount += 1;
        if (row.creditStatus.key === 'low' || row.creditStatus.key === 'exhausted') {
          acc.lowOrExhaustedCount += 1;
        }
        return acc;
      },
      {
        count: 0,
        allocated: 0,
        used: 0,
        pending: 0,
        remaining: 0,
        withRemainingCount: 0,
        lowOrExhaustedCount: 0,
      }
    );
  }, [filteredCreditRows]);

  const handleCreditSort = (key) => {
    setCreditSort((prev) => {
      if (prev.key === key) {
        return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { key, direction: key === 'full_name' ? 'asc' : 'desc' };
    });
  };

  const renderSortIcon = (key) => {
    if (creditSort.key !== key) {
      return <ChevronsUpDown size={13} style={{ opacity: 0.45 }} />;
    }
    return creditSort.direction === 'asc' ? <ChevronUp size={13} /> : <ChevronDown size={13} />;
  };

  const hasCreditFilters =
    Boolean(creditSearch.trim()) ||
    creditRoleFilter !== 'user' ||
    creditStatusFilter !== 'active' ||
    creditBalanceFilter !== 'all' ||
    Boolean(employeeFilter);

  const resetCreditFilters = () => {
    setCreditSearch('');
    setCreditRoleFilter('user');
    setCreditStatusFilter('active');
    setCreditBalanceFilter('all');
    setEmployeeFilter('');
  };

  const isPastLeave = (dateStr) => {
    if (!dateStr) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [y, m, d] = dateStr.split('-');
    return new Date(y, m - 1, d) < today;
  };

  // Calendar logic
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const daysInMonth = (m, y) => new Date(y, m + 1, 0).getDate();

  const getLeavesForDay = (monthIndex, day) => {
    const currentDate = new Date(year, monthIndex, day);
    const leavesOnDay = [];
    
    for (const req of filteredRequests) {
      if (req.status !== 'approved') continue;
      
      const [sYear, sMonth, sDay] = req.start_date.split('-');
      const start = new Date(sYear, sMonth - 1, sDay);
      
      const [eYear, eMonth, eDay] = req.end_date.split('-');
      const end = new Date(eYear, eMonth - 1, eDay);

      start.setHours(0,0,0,0);
      end.setHours(0,0,0,0);
      currentDate.setHours(0,0,0,0);
      
      if (currentDate >= start && currentDate <= end) {
        leavesOnDay.push(req);
      }
    }
    return leavesOnDay;
  };

  const exportCSV = () => {
    let csv = '';
    
    if (viewMode === 'calendar') {
      csv += 'Month,';
      for (let i = 1; i <= 31; i++) csv += `${i},`;
      csv += 'Total\n';

      months.forEach((monthName, mIndex) => {
        let row = `${monthName},`;
        const dInM = daysInMonth(mIndex, year);
        let totalLeaves = 0;
        
        for (let day = 1; day <= 31; day++) {
          if (day > dInM) {
            row += ',';
          } else {
            const leaves = getLeavesForDay(mIndex, day);
            const isLeave = leaves.length > 0;
            if (isLeave) totalLeaves++;
            row += isLeave ? `${leaves.length},` : '0,';
          }
        }
        row += `${totalLeaves}\n`;
        csv += row;
      });
    } else if (viewMode === 'credits') {
      csv += 'Employee ID,Employee Name,Role,Employee Type,Account Status,Year,Allocated Credits,Used Days,Pending Days,Remaining Credits,Credit Status,Leave Breakdown\n';
      filteredCreditRows.forEach((row) => {
        const empId = `EMP-${String(row.id).padStart(4, '0')}`;
        const accStatus = row.is_active ? 'Active' : 'Deactivated';
        const roleLabel = row.role === 'admin' ? 'Admin' : 'Employee';
        const remainingLabel = row.overused > 0 ? `0 (+${formatDays(row.overused)} over)` : formatDays(row.remaining);
        csv += toCsvRow([
          empId,
          row.full_name || '',
          roleLabel,
          row.employee_type || '',
          accStatus,
          year,
          formatDays(row.allocated),
          formatDays(row.usedDays),
          formatDays(row.pendingDays),
          remainingLabel,
          row.creditStatus?.label || '',
          row.breakdownSummary || '',
        ]) + '\n';
      });
      csv += toCsvRow([
        '',
        `TOTAL (${creditReportTotals.count} employees)`,
        '',
        '',
        '',
        year,
        formatDays(creditReportTotals.allocated),
        formatDays(creditReportTotals.used),
        formatDays(creditReportTotals.pending),
        formatDays(creditReportTotals.remaining),
        '',
        '',
      ]) + '\n';
    } else {
      csv += 'Employee,Leave Type,Start Date,End Date,Days,Reason,Status,Admin Remarks\n';
      filteredRequests.forEach(req => {
        const formatCsvDate = (dStr) => {
          if (!dStr) return '';
          const parts = dStr.split('-');
          if (parts.length !== 3) return dStr;
          const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          return `${months[parseInt(parts[1], 10)-1]} ${parseInt(parts[2], 10)}, ${parts[0]}`;
        };
        const sDate = formatCsvDate(req.start_date);
        const eDate = formatCsvDate(req.end_date);
        csv += toCsvRow([
          req.user_name || '',
          req.leave_type || '',
          sDate,
          eDate,
          req.total_days ?? '',
          req.reason || '',
          req.status || '',
          req.admin_remarks || '',
        ]) + '\n';
      });
    }

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      viewMode === 'calendar'
        ? `leave_calendar_${year}.csv`
        : viewMode === 'credits'
          ? `leave_credits_report_${year}.csv`
          : `leave_requests.csv`;
    a.click();
    window.URL.revokeObjectURL(url);

    logSystemAction(
      viewMode === 'credits' ? 'DOWNLOAD_LEAVE_CREDITS_REPORT' : 'DOWNLOAD_LEAVE_TRACKER',
      viewMode === 'credits'
        ? `Admin downloaded Remaining Leave Credits Report CSV (${a.download}).`
        : `Admin downloaded Leave Tracker CSV (${a.download}).`
    );
  };

  const exportCreditsPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait' });

    doc.setFontSize(17);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`Employee Leave Credits Report (${year})`, 14, 18);

    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    const generatedDate = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    doc.text(
      `Generated: ${generatedDate}   |   Employees: ${creditReportTotals.count}   |   Allocated: ${formatDays(creditReportTotals.allocated)}d   |   Used: ${formatDays(creditReportTotals.used)}d   |   Remaining: ${formatDays(creditReportTotals.remaining)}d`,
      14,
      25
    );

    const tableColumn = ['#', 'EMPLOYEE', 'TYPE', 'ALLOCATED', 'USED', 'PENDING', 'REMAINING', 'STATUS'];
    const tableRows = filteredCreditRows.map((row, idx) => [
      String(idx + 1),
      row.full_name,
      row.employee_type,
      formatDays(row.allocated),
      formatDays(row.usedDays),
      formatDays(row.pendingDays),
      row.overused > 0 ? `0 (+${formatDays(row.overused)})` : formatDays(row.remaining),
      row.creditStatus.label,
    ]);

    if (filteredCreditRows.length > 0) {
      tableRows.push([
        '',
        'TOTAL',
        `${creditReportTotals.count} Emp`,
        formatDays(creditReportTotals.allocated),
        formatDays(creditReportTotals.used),
        formatDays(creditReportTotals.pending),
        formatDays(creditReportTotals.remaining),
        '',
      ]);
    }

    autoTable(doc, {
      head: [tableColumn],
      body: tableRows.length > 0 ? tableRows : [['', 'No employees match the current filters.', '', '', '', '', '', '']],
      startY: 32,
      theme: 'grid',
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        lineWidth: 0.3,
        lineColor: [203, 213, 225],
        halign: 'center',
      },
      bodyStyles: {
        textColor: [15, 23, 42],
        lineWidth: 0.3,
        lineColor: [203, 213, 225],
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        1: { halign: 'left' },
        2: { halign: 'center', cellWidth: 18 },
        3: { halign: 'center', cellWidth: 22 },
        4: { halign: 'center', cellWidth: 18 },
        5: { halign: 'center', cellWidth: 19 },
        6: { halign: 'center', cellWidth: 24, fontStyle: 'bold' },
        7: { halign: 'center', cellWidth: 24 },
      },
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 3.5 },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.raw[1] === 'TOTAL') {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [241, 245, 249];
        } else if (data.section === 'body' && (data.column.index === 6 || data.column.index === 7)) {
          const status = data.row.raw[7];
          if (status === 'Exhausted' || status === 'Exceeded') {
            data.cell.styles.textColor = [220, 38, 38];
          } else if (status === 'Low') {
            data.cell.styles.textColor = [217, 119, 6];
          } else if (status === 'Available') {
            data.cell.styles.textColor = [5, 150, 105];
          }
        }
      },
    });

    doc.save(`Leave_Credits_Report_${year}.pdf`);
    logSystemAction('DOWNLOAD_LEAVE_CREDITS_REPORT', `Admin downloaded Remaining Leave Credits Report PDF for ${year}.`);
  };

  const exportSummaryPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait' });
    
    doc.setFontSize(18);
    doc.setFont("helvetica", "bold");
    doc.text(`Approved Leave Summary (${year})`, 14, 20);

    const summaryData = {};
    filteredRequests.forEach(req => {
      if (req.status !== 'approved') return;
      if (req.leave_type !== 'Leave') return;
      if (!req.start_date || !req.start_date.startsWith(year.toString())) return;

      const uid = req.user_id;
      if (!summaryData[uid]) {
        summaryData[uid] = {
          user_name: req.user_name,
          total_days: 0,
          records: []
        };
      }
      const days = parseInt(req.total_days || 0, 10);
      summaryData[uid].total_days += days;
      summaryData[uid].records.push(req);
    });

    const rows = Object.values(summaryData).sort((a, b) => b.total_days - a.total_days);

    const tableColumn = ["EMPLOYEE", "DATE SUBMITTED", "REASON", "TOTAL DAYS"];
    const tableRows = [];

    rows.forEach(row => {
      const datesList = row.records.map(r => formatDate(r.created_at || r.start_date)).join('\n');
      const reasonsList = row.records.map(r => `${r.reason} (${r.total_days} day${r.total_days > 1 ? 's' : ''})`).join('\n');
      
      tableRows.push([
        row.user_name,
        datesList,
        reasonsList,
        row.total_days.toString()
      ]);
    });

    autoTable(doc, {
      head: [tableColumn],
      body: tableRows,
      startY: 30,
      theme: 'grid',
      headStyles: { fillColor: [248, 250, 252], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.5, lineColor: [0, 0, 0] },
      bodyStyles: { textColor: [0, 0, 0], lineWidth: 0.5, lineColor: [0, 0, 0] },
      styles: { font: 'helvetica', fontSize: 10, cellPadding: 4, lineWidth: 0.5, lineColor: [0, 0, 0] }
    });

    doc.save(`Leave_Summary_${year}.pdf`);
    logSystemAction('DOWNLOAD_LEAVE_SUMMARY', `Admin downloaded Leave Summary PDF for ${year}.`);
  };

  return (
    <div className="page-container leave-mgmt-page">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1 className="page-title">Leave Management</h1>
          <p className="page-subtitle">Manage employee leave requests and remaining leave credit balances.</p>
        </div>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <div className="leave-view-switcher">
            <button
              type="button"
              className={`leave-view-tab ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => setViewMode('list')}
            >
              <List size={17} /> List
            </button>
            <button
              type="button"
              className={`leave-view-tab ${viewMode === 'calendar' ? 'active' : ''}`}
              onClick={() => setViewMode('calendar')}
            >
              <CalendarIcon size={17} /> Calendar
            </button>
            <button
              type="button"
              className={`leave-view-tab ${viewMode === 'summary' ? 'active' : ''}`}
              onClick={() => setViewMode('summary')}
            >
              <Users size={17} /> Summary
            </button>
            <button
              type="button"
              className={`leave-view-tab ${viewMode === 'credits' ? 'active' : ''}`}
              onClick={() => setViewMode('credits')}
            >
              <Award size={17} /> Credits Report
            </button>
          </div>
          {(viewMode === 'calendar' || viewMode === 'summary' || viewMode === 'credits') && (
            <select className="input-field" style={{ width: '120px', minWidth: '120px', margin: 0 }} value={year} onChange={e => setYear(parseInt(e.target.value, 10))}>
              {[year - 2, year - 1, year, year + 1, year + 2].map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          )}
          {(viewMode === 'summary' || viewMode === 'credits') && (
            <button
              type="button"
              className="btn btn-primary"
              style={{ background: '#3b82f6', color: 'white' }}
              onClick={viewMode === 'credits' ? exportCreditsPDF : exportSummaryPDF}
            >
              <FileText size={16} /> Export PDF
            </button>
          )}
          <button type="button" className="btn" style={{ background: '#10b981', color: 'white' }} onClick={exportCSV}>
            Export CSV
          </button>
        </div>
      </div>

      <div className="glass table-container" style={{ padding: '20px', marginBottom: '4px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '15px', flexWrap: 'wrap' }}>
          <label style={{ fontWeight: 'bold' }}>Filter Employee:</label>
          <select className="input-field" style={{ width: '250px', margin: 0 }} value={employeeFilter} onChange={e => setEmployeeFilter(e.target.value)}>
            <option value="">All Employees</option>
            {users.map(u => (
              <option key={u.id} value={u.id}>{u.full_name}</option>
            ))}
          </select>
        </div>
      </div>

      {viewMode === 'list' ? (
        <div className="glass table-container">
          <div className="table-responsive">
            <table className="premium-table">
              <thead>
                <tr>
                  {!employeeFilter && <th style={{ width: '40px', textAlign: 'center' }}>#</th>}
                  <th>Employee</th>
                  <th>Leave Type</th>
                  <th>Dates</th>
                  <th>Days</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'center' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRequests.length > 0 ? (
                  filteredRequests.map((req, index) => (
                    <tr key={req.id}>
                      {!employeeFilter && <td style={{ textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.85rem' }}>{index + 1}</td>}
                      <td><strong>{req.user_name}</strong></td>
                      <td>{req.leave_type}</td>
                      <td>{formatDate(req.start_date)} to {formatDate(req.end_date)}</td>
                      <td>{req.total_days}</td>
                      <td>{req.reason}</td>
                      <td>{getStatusBadge(req.status)}</td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'center', flexWrap: 'nowrap' }}>

                          {!isPastLeave(req.start_date) && (
                            <button className="btn" style={{ padding: '5px 8px', minWidth: '32px', background: '#6366f1', color: '#fff' }} title="Edit" onClick={() => openEditModal(req)}>
                              <Pencil size={15} />
                            </button>
                          )}
                          <button className="btn btn-danger" style={{ padding: '5px 8px', minWidth: '32px', background: '#dc2626' }} title="Delete" onClick={() => setDeleteModal({ open: true, req })}>
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={employeeFilter ? 7 : 8} style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>
                      No leave requests found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : viewMode === 'calendar' ? (
        <div className="glass table-container" style={{ background: '#fff', borderRadius: '12px', overflow: 'hidden', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.05)' }}>
          <div className="table-responsive" style={{ overflowX: 'auto' }}>
            <table style={{ minWidth: '1200px', width: '100%', fontSize: '0.85rem', borderCollapse: 'separate', borderSpacing: '0' }}>
              <thead>
                <tr>
                  <th style={{ position: 'sticky', left: 0, background: '#f8fafc', zIndex: 2, padding: '14px 16px', color: '#475569', fontWeight: '600', textAlign: 'left', borderBottom: '1px solid #e2e8f0', borderRight: '1px solid #e2e8f0', textTransform: 'uppercase', letterSpacing: '0.5px', fontSize: '0.75rem' }}>Month</th>
                  {Array.from({ length: 31 }, (_, i) => (
                    <th key={i + 1} style={{ textAlign: 'center', padding: '14px 4px', color: '#475569', fontWeight: '600', borderBottom: '1px solid #e2e8f0', borderRight: '1px solid #e2e8f0', width: '32px', fontSize: '0.75rem' }}>{i + 1}</th>
                  ))}
                  <th style={{ textAlign: 'center', background: '#f8fafc', padding: '14px 16px', color: '#475569', fontWeight: '600', borderBottom: '1px solid #e2e8f0', textTransform: 'uppercase', letterSpacing: '0.5px', fontSize: '0.75rem' }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {months.map((monthName, mIndex) => {
                  const dInM = daysInMonth(mIndex, year);
                  let totalLeaves = 0;
                  return (
                    <tr key={monthName} style={{ transition: 'background-color 0.2s ease', backgroundColor: '#fff' }} onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f8fafc'} onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#fff'}>
                      <td style={{ position: 'sticky', left: 0, backgroundColor: 'inherit', fontWeight: '600', color: '#1e293b', zIndex: 1, padding: '12px 16px', borderBottom: '1px solid #e2e8f0', borderRight: '1px solid #e2e8f0' }}>
                        {monthName}
                      </td>
                      {Array.from({ length: 31 }, (_, dIndex) => {
                        const day = dIndex + 1;
                        if (day > dInM) return <td key={day} style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', borderRight: '1px solid #e2e8f0', backgroundImage: 'repeating-linear-gradient(45deg, #f1f5f9 25%, transparent 25%, transparent 75%, #f1f5f9 75%, #f1f5f9)', backgroundSize: '10px 10px' }}></td>;
                        
                        const leaves = getLeavesForDay(mIndex, day);
                        const count = leaves.length;
                        totalLeaves += count;
                        
                        return (
                          <td key={day} style={{ 
                            textAlign: 'center', 
                            padding: '6px 4px',
                            borderBottom: '1px solid #e2e8f0',
                            borderRight: '1px solid #e2e8f0',
                            background: 'transparent'
                          }}>
                            {count > 0 ? (
                              <div 
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  width: '24px',
                                  height: '24px',
                                  borderRadius: '6px',
                                  background: 'linear-gradient(135deg, #3b82f6, #2563eb)',
                                  color: '#fff',
                                  fontWeight: 'bold',
                                  fontSize: '0.75rem',
                                  boxShadow: '0 2px 4px rgba(59, 130, 246, 0.3)',
                                  cursor: 'pointer',
                                  transition: 'transform 0.2s ease'
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.15)'}
                                onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
                                title={leaves.map(l => l.user_name).join(', ')}
                              >
                                {count}
                              </div>
                            ) : (
                              <span style={{ color: '#cbd5e1', fontSize: '0.75rem' }}>-</span>
                            )}
                          </td>
                        );
                      })}
                      <td style={{ textAlign: 'center', fontWeight: 'bold', color: '#0f172a', background: '#f8fafc', padding: '12px 16px', borderBottom: '1px solid #e2e8f0' }}>{totalLeaves}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : viewMode === 'summary' ? (
        (() => {
          const summaryData = {};
          filteredRequests.forEach(req => {
            if (req.status !== 'approved') return;
            if (req.leave_type !== 'Leave') return;
            
            // Year filter based on start_date
            if (!req.start_date || !req.start_date.startsWith(year.toString())) return;

            const uid = req.user_id;
            if (!summaryData[uid]) {
              summaryData[uid] = {
                user_name: req.user_name,
                total_days: 0,
                records: []
              };
            }
            const days = parseInt(req.total_days || 0, 10);
            summaryData[uid].total_days += days;
            summaryData[uid].records.push(req);
          });

          const rows = Object.values(summaryData).sort((a, b) => b.total_days - a.total_days);

          return (
            <div className="glass table-container" style={{ background: '#fff', padding: '20px' }}>
              <h3 style={{ marginBottom: '16px' }}>Approved Leave Summary ({year})</h3>
              <div className="table-responsive">
                <table className="premium-table" style={{ borderCollapse: 'collapse', border: '2px solid #000' }}>
                  <thead>
                    <tr>
                      <th style={{ border: '1px solid #000', background: '#f8fafc', width: '25%' }}>Employee</th>
                      <th style={{ border: '1px solid #000', background: '#f8fafc', width: '25%' }}>Date Submitted</th>
                      <th style={{ border: '1px solid #000', background: '#f8fafc', width: '35%' }}>Reason</th>
                      <th style={{ textAlign: 'center', border: '1px solid #000', background: '#e2e8f0', fontWeight: 'bold', width: '15%' }}>Total Days</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length > 0 ? (
                      rows.map(row => (
                        <tr key={row.user_name}>
                          <td style={{ border: '1px solid #000', fontWeight: 'bold', verticalAlign: 'top' }}>{row.user_name}</td>
                          <td style={{ border: '1px solid #000', verticalAlign: 'top' }}>
                            <ul style={{ margin: 0, paddingLeft: '16px' }}>
                              {row.records.map((r, i) => (
                                <li key={i} style={{ marginBottom: '4px' }}>
                                  {formatDate(r.created_at || r.start_date)}
                                </li>
                              ))}
                            </ul>
                          </td>
                          <td style={{ border: '1px solid #000', verticalAlign: 'top' }}>
                            <ul style={{ margin: 0, paddingLeft: '16px' }}>
                              {row.records.map((r, i) => (
                                <li key={i} style={{ marginBottom: '4px' }}>
                                  {r.reason} ({r.total_days} day{r.total_days > 1 ? 's' : ''})
                                </li>
                              ))}
                            </ul>
                          </td>
                          <td style={{ textAlign: 'center', border: '1px solid #000', fontWeight: 'bold', background: '#f8fafc', verticalAlign: 'top' }}>
                            {row.total_days}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} style={{ textAlign: 'center', padding: '30px', border: '1px solid #000' }}>
                          No approved leaves found for {year}.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()
      ) : (
        <>
          <section className="leave-kpi-grid" aria-label="Leave Credits Overview">
            <article className="leave-kpi-card">
              <div className="leave-kpi-top">
                <span>Employees in Report</span>
                <span className="leave-kpi-icon tone-blue">
                  <Users size={15} />
                </span>
              </div>
              <strong className="leave-kpi-value">{creditReportTotals.count}</strong>
              <span className="leave-kpi-meta">
                {creditReportTotals.withRemainingCount} with remaining credits
              </span>
            </article>

            <article className="leave-kpi-card">
              <div className="leave-kpi-top">
                <span>Total Allocated Credits</span>
                <span className="leave-kpi-icon tone-indigo">
                  <Award size={15} />
                </span>
              </div>
              <strong className="leave-kpi-value">{formatDays(creditReportTotals.allocated)} d</strong>
              <span className="leave-kpi-meta">Annual allowance pool ({year})</span>
            </article>

            <article className="leave-kpi-card">
              <div className="leave-kpi-top">
                <span>Approved Leave Used</span>
                <span className="leave-kpi-icon tone-amber">
                  <Clock size={15} />
                </span>
              </div>
              <strong className="leave-kpi-value">{formatDays(creditReportTotals.used)} d</strong>
              <span className="leave-kpi-meta">
                {creditReportTotals.pending > 0
                  ? `${formatDays(creditReportTotals.pending)} d pending approval`
                  : `Approved requests in ${year}`}
              </span>
            </article>

            <article className="leave-kpi-card">
              <div className="leave-kpi-top">
                <span>Total Remaining Credits</span>
                <span className="leave-kpi-icon tone-emerald">
                  <CheckCircle2 size={15} />
                </span>
              </div>
              <strong className="leave-kpi-value">{formatDays(creditReportTotals.remaining)} d</strong>
              <span className="leave-kpi-meta">
                {creditReportTotals.lowOrExhaustedCount > 0
                  ? `${creditReportTotals.lowOrExhaustedCount} low or exhausted`
                  : 'All balances healthy'}
              </span>
            </article>
          </section>

          <section className="leave-report-toolbar">
            <div className="leave-report-filters">
              <div className="leave-search-wrap">
                <Search size={15} className="leave-search-icon" />
                <input
                  type="text"
                  className="leave-search-input"
                  placeholder="Search name, @username, or ID..."
                  value={creditSearch}
                  onChange={(e) => setCreditSearch(e.target.value)}
                  aria-label="Search employees in credits report"
                />
                {creditSearch && (
                  <button
                    type="button"
                    className="leave-search-clear"
                    onClick={() => setCreditSearch('')}
                    aria-label="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <select
                className="leave-filter-select"
                value={creditStatusFilter}
                onChange={(e) => setCreditStatusFilter(e.target.value)}
                aria-label="Filter by account status"
              >
                <option value="active">Active Only</option>
                <option value="all">All Status</option>
                <option value="inactive">Deactivated</option>
              </select>

              <select
                className="leave-filter-select"
                value={creditRoleFilter}
                onChange={(e) => setCreditRoleFilter(e.target.value)}
                aria-label="Filter by role"
              >
                <option value="user">Employees Only</option>
                <option value="all">All Accounts</option>
              </select>

              <select
                className="leave-filter-select"
                value={creditBalanceFilter}
                onChange={(e) => setCreditBalanceFilter(e.target.value)}
                aria-label="Filter by leave credit status"
              >
                <option value="all">All Balances</option>
                <option value="available">Available</option>
                <option value="low">Low Credits</option>
                <option value="exhausted">Exhausted / Exceeded</option>
                <option value="none">No Credits Assigned</option>
              </select>

              {hasCreditFilters && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ padding: '7px 12px', fontSize: '0.82rem' }}
                  onClick={resetCreditFilters}
                >
                  Reset
                </button>
              )}
            </div>

            <div className="leave-report-meta">
              <span>Showing {filteredCreditRows.length} employee{filteredCreditRows.length === 1 ? '' : 's'}</span>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: '6px 10px', fontSize: '0.8rem' }}
                onClick={() => {
                  fetchRequests();
                  fetchUsers();
                }}
                disabled={loading}
                title="Refresh employee credits and leave requests"
              >
                <RefreshCw size={14} /> Refresh
              </button>
            </div>
          </section>

          <div className="glass table-container">
            <div className="table-responsive">
              <table className="premium-table">
                <thead>
                  <tr>
                    <th style={{ width: '48px', textAlign: 'center' }}>#</th>
                    <th>
                      <button type="button" className="leave-sort-btn" onClick={() => handleCreditSort('full_name')}>
                        Employee {renderSortIcon('full_name')}
                      </button>
                    </th>
                    <th style={{ textAlign: 'center' }}>
                      <button type="button" className="leave-sort-btn" onClick={() => handleCreditSort('allocated')}>
                        Allocated {renderSortIcon('allocated')}
                      </button>
                    </th>
                    <th style={{ textAlign: 'center' }}>
                      <button type="button" className="leave-sort-btn" onClick={() => handleCreditSort('used')}>
                        Used ({year}) {renderSortIcon('used')}
                      </button>
                    </th>
                    <th style={{ textAlign: 'center' }}>
                      <button type="button" className="leave-sort-btn" onClick={() => handleCreditSort('pending')}>
                        Pending {renderSortIcon('pending')}
                      </button>
                    </th>
                    <th>
                      <button type="button" className="leave-sort-btn" onClick={() => handleCreditSort('remaining')}>
                        Remaining Credits {renderSortIcon('remaining')}
                      </button>
                    </th>
                    <th style={{ textAlign: 'center' }}>Balance Status</th>
                    <th style={{ textAlign: 'center' }}>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCreditRows.length > 0 ? (
                    <>
                      {filteredCreditRows.map((row, idx) => {
                        const avatarUrl = resolveProfilePictureUrl(row.profile_picture);
                        const showAvatar = Boolean(avatarUrl) && !brokenAvatars[row.id];
                        const remainingColor =
                          row.creditStatus.tone === 'exhausted'
                            ? '#ef4444'
                            : row.creditStatus.tone === 'low'
                              ? '#f59e0b'
                              : row.creditStatus.tone === 'available'
                                ? '#10b981'
                                : '#64748b';

                        return (
                          <tr
                            key={row.id}
                            className="leave-clickable-row"
                            onClick={() => setDetailModal({ open: true, employeeRow: row })}
                          >
                            <td data-label="#" style={{ textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600 }}>
                              {idx + 1}
                            </td>
                            <td data-label="Employee" className="employee-info-cell">
                              <div className="leave-emp-cell">
                                {showAvatar ? (
                                  <img
                                    src={avatarUrl}
                                    alt={row.full_name}
                                    className="leave-emp-avatar"
                                    onError={() => setBrokenAvatars((prev) => ({ ...prev, [row.id]: true }))}
                                  />
                                ) : (
                                  <div className="leave-emp-avatar-fallback">{getInitials(row.full_name)}</div>
                                )}
                                <div className="leave-emp-info">
                                  <div className="leave-emp-name-row">
                                    <strong>{row.full_name}</strong>
                                    <span className={`leave-mini-badge ${row.employee_type === 'Fixed' ? 'type-fixed' : 'type-timed'}`}>
                                      {row.employee_type}
                                    </span>
                                    {!row.is_active && (
                                      <span className="leave-mini-badge inactive">Inactive</span>
                                    )}
                                  </div>
                                  <span className="leave-emp-sub">
                                    @{row.username || 'user'} · EMP-{String(row.id).padStart(4, '0')}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td data-label="Allocated" style={{ textAlign: 'center', fontWeight: 600 }}>
                              {formatDays(row.allocated)} {row.allocated === 1 ? 'day' : 'days'}
                            </td>
                            <td data-label={`Used (${year})`} style={{ textAlign: 'center' }}>
                              <div style={{ fontWeight: 600 }}>
                                {formatDays(row.usedDays)} {row.usedDays === 1 ? 'day' : 'days'}
                              </div>
                              {row.breakdownSummary && (
                                <div className="leave-used-breakdown">{row.breakdownSummary}</div>
                              )}
                            </td>
                            <td data-label="Pending" style={{ textAlign: 'center' }}>
                              {row.pendingDays > 0 ? (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    padding: '3px 9px',
                                    borderRadius: '999px',
                                    fontSize: '0.76rem',
                                    fontWeight: 600,
                                    background: 'rgba(245, 158, 11, 0.14)',
                                    color: '#d97706',
                                  }}
                                >
                                  {formatDays(row.pendingDays)} d
                                </span>
                              ) : (
                                <span style={{ color: 'var(--text-muted)' }}>0</span>
                              )}
                            </td>
                            <td data-label="Remaining Credits">
                              <div className="leave-remaining-wrap">
                                <div className="leave-remaining-top">
                                  <span className="leave-remaining-value" style={{ color: remainingColor }}>
                                    {formatDays(row.remaining)} {row.remaining === 1 ? 'day' : 'days'}
                                  </span>
                                  <span className="leave-remaining-sub">
                                    {row.overused > 0
                                      ? `+${formatDays(row.overused)} over`
                                      : row.allocated > 0
                                        ? `${row.remainingPct}% left`
                                        : '—'}
                                  </span>
                                </div>
                                <div className="leave-progress-track">
                                  <div
                                    className="leave-progress-fill"
                                    style={{
                                      width: `${row.allocated > 0 ? row.remainingPct : 0}%`,
                                      background: remainingColor,
                                    }}
                                  />
                                </div>
                              </div>
                            </td>
                            <td data-label="Balance Status" style={{ textAlign: 'center' }}>
                              <span className={`leave-status-pill ${row.creditStatus.tone}`}>
                                {(row.creditStatus.tone === 'exhausted' || row.creditStatus.tone === 'low') && (
                                  <AlertTriangle size={12} />
                                )}
                                {row.creditStatus.tone === 'available' && <CheckCircle2 size={12} />}
                                {row.creditStatus.label}
                              </span>
                            </td>
                            <td data-label="Details" className="actions-cell" style={{ textAlign: 'center' }}>
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                                title="View leave credit breakdown"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDetailModal({ open: true, employeeRow: row });
                                }}
                              >
                                <Eye size={14} /> View
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      <tr className="leave-totals-row">
                        <td style={{ textAlign: 'center' }}>—</td>
                        <td>Total ({creditReportTotals.count} employee{creditReportTotals.count === 1 ? '' : 's'})</td>
                        <td style={{ textAlign: 'center' }}>{formatDays(creditReportTotals.allocated)} days</td>
                        <td style={{ textAlign: 'center' }}>{formatDays(creditReportTotals.used)} days</td>
                        <td style={{ textAlign: 'center' }}>{formatDays(creditReportTotals.pending)} days</td>
                        <td>
                          <strong style={{ color: '#10b981' }}>
                            {formatDays(creditReportTotals.remaining)} days remaining
                          </strong>
                        </td>
                        <td style={{ textAlign: 'center' }}>—</td>
                        <td style={{ textAlign: 'center' }}>—</td>
                      </tr>
                    </>
                  ) : (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>
                        <div>No employees match the selected filters for {year}.</div>
                        {creditRoleFilter === 'user' && users.some((u) => u.role === 'admin') && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            style={{ marginTop: '10px' }}
                            onClick={() => setCreditRoleFilter('all')}
                          >
                            Include Admin Accounts
                          </button>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ── Employee Leave Credits Breakdown Modal ────────────────────────── */}
      {detailModal.open && detailModal.employeeRow && (
        <div className="modal-overlay" onClick={() => setDetailModal({ open: false, employeeRow: null })}>
          <div
            className="modal-content leave-detail-modal"
            style={{ maxWidth: '760px', width: '95%', maxHeight: '88vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h3 style={{ marginBottom: '4px' }}>
                  {detailModal.employeeRow.full_name} — Leave Credits ({year})
                </h3>
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  @{detailModal.employeeRow.username || 'user'} · EMP-{String(detailModal.employeeRow.id).padStart(4, '0')} · {detailModal.employeeRow.employee_type}
                </p>
              </div>
              <button
                type="button"
                className="close-btn"
                onClick={() => setDetailModal({ open: false, employeeRow: null })}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div className="leave-detail-stats">
                <div className="leave-detail-stat">
                  <span>Allocated</span>
                  <strong>{formatDays(detailModal.employeeRow.allocated)} d</strong>
                </div>
                <div className="leave-detail-stat">
                  <span>Approved Used</span>
                  <strong>{formatDays(detailModal.employeeRow.usedDays)} d</strong>
                </div>
                <div className="leave-detail-stat">
                  <span>Pending</span>
                  <strong>{formatDays(detailModal.employeeRow.pendingDays)} d</strong>
                </div>
                <div className="leave-detail-stat">
                  <span>Remaining</span>
                  <strong
                    style={{
                      color:
                        detailModal.employeeRow.creditStatus.tone === 'exhausted'
                          ? '#ef4444'
                          : detailModal.employeeRow.creditStatus.tone === 'low'
                            ? '#f59e0b'
                            : '#10b981',
                    }}
                  >
                    {formatDays(detailModal.employeeRow.remaining)} d
                  </strong>
                </div>
              </div>

              {detailModal.employeeRow.overused > 0 && (
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: '10px',
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.28)',
                    color: '#ef4444',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                  }}
                >
                  Note: Approved leaves exceed allocated credits by {formatDays(detailModal.employeeRow.overused)} day(s).
                </div>
              )}

              {detailModal.employeeRow.pendingDays > 0 && (
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: '10px',
                    background: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.25)',
                    color: '#d97706',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                  }}
                >
                  Projected remaining if all pending requests are approved:{' '}
                  {formatDays(Math.max(0, detailModal.employeeRow.remaining - detailModal.employeeRow.pendingDays))} day(s).
                </div>
              )}

              {Object.keys(detailModal.employeeRow.usedByType).length > 0 && (
                <div>
                  <h4 style={{ fontSize: '0.86rem', marginBottom: '8px', color: 'var(--text-muted)' }}>
                    Approved Days by Leave Type ({year})
                  </h4>
                  <div className="leave-type-chips">
                    {Object.entries(detailModal.employeeRow.usedByType).map(([type, days]) => (
                      <span key={type} className="leave-type-chip">
                        {type}: {formatDays(days)} d
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h4 style={{ fontSize: '0.86rem', marginBottom: '10px', color: 'var(--text-muted)' }}>
                  Leave Requests in {year} ({detailModal.employeeRow.yearRequests.length})
                </h4>
                {detailModal.employeeRow.yearRequests.length > 0 ? (
                  <div className="table-responsive" style={{ maxHeight: '260px', overflowY: 'auto' }}>
                    <table className="premium-table">
                      <thead>
                        <tr>
                          <th>Leave Type</th>
                          <th>Dates</th>
                          <th style={{ textAlign: 'center' }}>Days</th>
                          <th>Reason</th>
                          <th style={{ textAlign: 'center' }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailModal.employeeRow.yearRequests.map((req) => (
                          <tr key={req.id}>
                            <td data-label="Leave Type"><strong>{req.leave_type}</strong></td>
                            <td data-label="Dates">
                              {formatDate(req.start_date)} to {formatDate(req.end_date)}
                            </td>
                            <td data-label="Days" style={{ textAlign: 'center' }}>
                              {formatDays(req.total_days)}
                            </td>
                            <td data-label="Reason">{req.reason || '—'}</td>
                            <td data-label="Status" style={{ textAlign: 'center' }}>
                              {getStatusBadge(req.status)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                    No leave requests recorded for {year}.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Approve / Reject Modal ─────────────────────────────────────────── */}
      {actionModal.open && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 style={{ textTransform: 'capitalize' }}>{actionModal.action} Request</h3>
              <button className="close-btn" onClick={() => setActionModal({ open: false, req: null, action: '' })}><X size={20} /></button>
            </div>
            <form onSubmit={handleActionSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
              <p>Are you sure you want to <strong>{actionModal.action}</strong> the request from {actionModal.req?.user_name}?</p>
              <div className="input-group">
                <label>Remarks (Optional)</label>
                <textarea className="input-field" value={remarks} onChange={e => setRemarks(e.target.value)} rows="3" placeholder="Enter any remarks..."></textarea>
              </div>
              <button type="submit" className={`btn ${actionModal.action === 'approved' ? 'btn-primary' : 'btn-danger'}`} disabled={loading} style={{ width: '100%', justifyContent: 'center' }}>
                Confirm {actionModal.action}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ── Edit Modal ────────────────────────────────────────────────────── */}
      {editModal.open && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '800px', width: '100%' }}>
            <div className="modal-header">
              <h3>Edit Leave Request</h3>
              <button className="close-btn" onClick={() => setEditModal({ open: false, req: null })}><X size={20} /></button>
            </div>
            <form onSubmit={handleEditSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                Editing request for <strong>{editModal.req?.user_name}</strong>
              </p>
              
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="input-group">
                  <label>Leave Type</label>
                  <select className="input-field" name="leave_type" value={editForm.leave_type} onChange={handleEditChange} required>
                    {LEAVE_TYPES.map(lt => <option key={lt} value={lt}>{lt}</option>)}
                  </select>
                </div>
                <div className="input-group">
                  <label>Status</label>
                  <select className="input-field" name="status" value={editForm.status} onChange={handleEditChange}>
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>

                <div className="input-group">
                  <label>Start Date</label>
                  <input className="input-field" type="date" name="start_date" value={editForm.start_date} onChange={handleEditChange} required />
                </div>
                <div className="input-group">
                  <label>End Date</label>
                  <input className="input-field" type="date" name="end_date" value={editForm.end_date} onChange={handleEditChange} required />
                </div>

                <div className="input-group">
                  <label>Total Days</label>
                  <input className="input-field" type="number" name="total_days" value={editForm.total_days} onChange={handleEditChange} min="1" required />
                </div>
                <div></div>

                <div className="input-group">
                  <label>Reason</label>
                  <textarea className="input-field" name="reason" value={editForm.reason} onChange={handleEditChange} rows="4" required></textarea>
                </div>
                <div className="input-group">
                  <label>Admin Remarks</label>
                  <textarea className="input-field" name="admin_remarks" value={editForm.admin_remarks} onChange={handleEditChange} rows="4" placeholder="Optional remarks..."></textarea>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                <button type="button" className="btn" style={{ flex: 1, justifyContent: 'center' }} onClick={() => setEditModal({ open: false, req: null })}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={loading} style={{ flex: 1, justifyContent: 'center', background: '#6366f1' }}>
                  {loading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Delete Confirmation Modal ─────────────────────────────────────── */}
      {deleteModal.open && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '420px', width: '100%' }}>
            <div className="modal-header">
              <h3 style={{ color: '#dc2626' }}>Delete Leave Request</h3>
              <button className="close-btn" onClick={() => setDeleteModal({ open: false, req: null })}><X size={20} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <p style={{ margin: 0 }}>
                Are you sure you want to <strong style={{ color: '#dc2626' }}>permanently delete</strong> the{' '}
                <strong>{deleteModal.req?.leave_type}</strong> request from{' '}
                <strong>{deleteModal.req?.user_name}</strong>? This action cannot be undone.
              </p>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button className="btn" style={{ flex: 1, justifyContent: 'center' }} onClick={() => setDeleteModal({ open: false, req: null })}>Cancel</button>
                <button className="btn btn-danger" disabled={loading} style={{ flex: 1, justifyContent: 'center', background: '#dc2626' }} onClick={handleDeleteConfirm}>
                  {loading ? 'Deleting...' : 'Yes, Delete'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LeaveManagement;

