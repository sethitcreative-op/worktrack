import React, { useState, useEffect, useMemo, useCallback } from 'react';
import axios from 'axios';
import {
  Users,
  UserPlus,
  Trash2,
  Edit2,
  X,
  Clock,
  DollarSign,
  Briefcase,
  Search,
  Download,
  CheckCircle,
  ChevronDown,
  FileText,
  User,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Crown,
  Mail,
  Phone,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import './EmployeeManagement.css';
import API_BASE from '../../config/api';
import { useNotification } from '../../context/NotificationContext';

const INITIAL_FORM = {
  username: '',
  password: '',
  full_name: '',
  hourly_rate: '',
  weekly_rate: '',
  role: 'user',
  email: '',
  phone_code: '+1',
  phone_number: '',
  address: '',
  id_number: '',
  sex: '',
  is_active: 1,
  leave_credits: 0,
  employee_type: 'Timed',
};

const formatTime12h = (val) => {
  if (!val) return '—';
  const str = String(val).trim();
  if (!str || str.includes('1900-01-01') || str.includes('0000-00-00')) return '—';
  const timePart = str.includes(' ') ? str.split(' ')[1] : str;
  if (!timePart || !timePart.includes(':')) return '—';
  const [hStr, mStr] = timePart.split(':');
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h)) return '—';
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${mStr} ${period}`;
};

const formatDateShort = (val) => {
  if (!val) return '—';
  const str = String(val).slice(0, 10);
  const [y, m, d] = str.split('-').map(Number);
  if (!y || !m || !d) return str;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
};

const isEmployeeOnline = (lastActive) => {
  if (!lastActive) return false;
  const dt = new Date(String(lastActive).replace(' ', 'T'));
  if (Number.isNaN(dt.getTime())) return false;
  const diffMins = (Date.now() - dt.getTime()) / 60000;
  return diffMins >= -5 && diffMins <= 10;
};

const getAvatarGradient = (name = '') => {
  const gradients = [
    'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)',
    'linear-gradient(135deg, #10b981 0%, #059669 100%)',
    'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)',
    'linear-gradient(135deg, #ec4899 0%, #db2777 100%)',
    'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
    'linear-gradient(135deg, #06b6d4 0%, #0891b2 100%)',
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return gradients[Math.abs(hash) % gradients.length];
};

const EmployeeManagement = () => {
  const { addNotification } = useNotification();
  const [employees, setEmployees] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeModalTab, setActiveModalTab] = useState('profile');
  const [formError, setFormError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [viewMode, setViewMode] = useState('table'); // 'table' | 'card'
  const [brokenAvatars, setBrokenAvatars] = useState({});

  // Employee Details View State
  const [selectedEmployeeForView, setSelectedEmployeeForView] = useState(null);
  const [employeeDtrRecords, setEmployeeDtrRecords] = useState([]);
  const [employeeGovIds, setEmployeeGovIds] = useState([]);
  const [govIdForm, setGovIdForm] = useState({ id_type: '', id_number: '', file: null });
  const [govIdUploading, setGovIdUploading] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('profile'); // 'profile' | 'government' | 'dtr'

  // Form State
  const [formData, setFormData] = useState(INITIAL_FORM);
  const [profilePictureFile, setProfilePictureFile] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);
  const [govIdFile, setGovIdFile] = useState(null);

  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user'));
    } catch {
      return null;
    }
  }, []);

  const fetchEmployees = useCallback(async () => {
    try {
      const res = await axios.get(`${API_BASE}/employees.php?action=list`);
      let data = res.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          data = null;
        }
      }
      if (data?.status === 'success' && Array.isArray(data.data)) {
        setEmployees(data.data);
        setBrokenAvatars({});
      }
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin') {
      fetchEmployees();
    }
  }, [user?.role, fetchEmployees]);

  useEffect(() => {
    if (selectedEmployeeForView && activeTab === 'government') {
      axios
        .get(`${API_BASE}/government_ids.php?user_id=${selectedEmployeeForView.id}`)
        .then((res) => {
          if (res.data.status === 'success') {
            setEmployeeGovIds(res.data.data);
          }
        })
        .catch((err) => console.error('Error fetching government IDs', err));
    }
  }, [selectedEmployeeForView, activeTab]);

  const handleGovIdUpload = async (e) => {
    e.preventDefault();
    if (!govIdForm.id_type || !govIdForm.id_number || !govIdForm.file || !selectedEmployeeForView) {
      addNotification({ type: 'warning', message: 'Please fill all fields and select a file.' });
      return;
    }
    setGovIdUploading(true);
    const fd = new FormData();
    fd.append('user_id', selectedEmployeeForView.id);
    fd.append('id_type', govIdForm.id_type);
    fd.append('id_number', govIdForm.id_number);
    fd.append('file', govIdForm.file);

    try {
      const res = await axios.post(`${API_BASE}/government_ids.php`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (res.data.status === 'success') {
        addNotification({ type: 'success', message: 'Government ID uploaded successfully!' });
        setGovIdForm({ id_type: '', id_number: '', file: null });
        const fetchRes = await axios.get(
          `${API_BASE}/government_ids.php?user_id=${selectedEmployeeForView.id}`
        );
        if (fetchRes.data.status === 'success') {
          setEmployeeGovIds(fetchRes.data.data);
        }
      } else {
        addNotification({ type: 'error', message: res.data.message });
      }
    } catch {
      addNotification({ type: 'error', message: 'Failed to upload Government ID.' });
    }
    setGovIdUploading(false);
  };

  const handleDeleteGovId = async (id) => {
    if (!window.confirm('Are you sure you want to delete this Government ID?')) return;
    try {
      const res = await axios.delete(`${API_BASE}/government_ids.php?id=${id}`);
      if (res.data.status === 'success') {
        addNotification({ type: 'success', message: 'Government ID deleted.' });
        setEmployeeGovIds((prev) => prev.filter((gid) => gid.id !== id));
      } else {
        addNotification({ type: 'error', message: res.data.message });
      }
    } catch {
      addNotification({ type: 'error', message: 'Failed to delete ID.' });
    }
  };

  const filteredEmployees = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    return employees.filter((emp) => {
      if (query) {
        const empCode = `emp-${String(emp.id).padStart(4, '0')}`;
        const matchesQuery =
          (emp.full_name || '').toLowerCase().includes(query) ||
          (emp.username || '').toLowerCase().includes(query) ||
          (emp.email || '').toLowerCase().includes(query) ||
          empCode.includes(query);
        if (!matchesQuery) return false;
      }
      if (roleFilter !== 'all' && emp.role !== roleFilter) return false;
      const empType = (emp.employee_type || '').toLowerCase() === 'fixed' ? 'Fixed' : 'Timed';
      if (typeFilter !== 'all' && empType !== typeFilter) return false;
      const isActive = parseInt(emp.is_active ?? 1, 10) !== 0;
      if (statusFilter === 'active' && !isActive) return false;
      if (statusFilter === 'inactive' && isActive) return false;
      return true;
    });
  }, [employees, searchQuery, roleFilter, typeFilter, statusFilter]);

  const stats = useMemo(() => {
    const total = employees.length;
    const active = employees.filter((e) => parseInt(e.is_active ?? 1, 10) !== 0).length;
    const online = employees.filter((e) => isEmployeeOnline(e.last_active)).length;
    const fixed = employees.filter((e) => (e.employee_type || '').toLowerCase() === 'fixed').length;
    const timed = total - fixed;
    const admins = employees.filter((e) => e.role === 'admin').length;
    return { total, active, inactive: total - active, online, timed, fixed, admins, staff: total - admins };
  }, [employees]);

  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setProfilePictureFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setPreviewImage(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handlePhoneChange = (e) => {
    const rawValue = e.target.value.replace(/[^\d]/g, '');
    let formattedValue = rawValue;
    if (rawValue.length > 3 && rawValue.length <= 6) {
      formattedValue = `${rawValue.slice(0, 3)}-${rawValue.slice(3)}`;
    } else if (rawValue.length > 6) {
      formattedValue = `${rawValue.slice(0, 3)}-${rawValue.slice(3, 6)}-${rawValue.slice(6, 10)}`;
    }
    setFormData({ ...formData, phone_number: formattedValue });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setLoading(true);

    if (
      !formData.full_name ||
      !formData.username ||
      !formData.sex ||
      !formData.role ||
      (!editingId && !formData.password)
    ) {
      setFormError('Please fill out all required fields (Name, Username, Sex, Password).');
      setLoading(false);
      return;
    }

    try {
      const isFixed = (formData.employee_type || '').toLowerCase() === 'fixed';
      const data = new FormData();
      data.append('username', formData.username);
      data.append('full_name', formData.full_name);
      data.append('hourly_rate', isFixed ? '0' : formData.hourly_rate || '0');
      data.append('weekly_rate', isFixed ? formData.weekly_rate || '0' : '0');
      data.append('ot_rate', '0');
      data.append('role', formData.role);
      data.append('email', formData.email || '');
      const fullPhone = formData.phone_number ? `${formData.phone_code} ${formData.phone_number}` : '';
      data.append('phone', fullPhone);
      data.append('address', formData.address || '');
      data.append('id_number', formData.id_number || '');
      if (formData.sex) data.append('sex', formData.sex);
      data.append('is_active', formData.is_active !== undefined ? formData.is_active : 1);
      data.append('leave_credits', formData.leave_credits || 0);
      data.append('employee_type', isFixed ? 'Fixed' : 'Timed');
      if (formData.password) data.append('password', formData.password);
      if (profilePictureFile) data.append('profile_picture', profilePictureFile);
      if (govIdFile) data.append('gov_id_file', govIdFile);
      if (editingId) {
        data.append('id', editingId);
        data.append('_method', 'PUT');
      }

      const res = await axios.post(`${API_BASE}/employees.php`, data);

      if (res.data.status === 'success') {
        const savedHourlyRate = isFixed ? '0.00' : formData.hourly_rate || '0.00';
        const savedWeeklyRate = isFixed ? formData.weekly_rate || '0.00' : '0.00';
        const savedType = isFixed ? 'Fixed' : 'Timed';

        if (editingId) {
          if (String(editingId) === String(user.id)) {
            const updatedUser = {
              ...user,
              ...formData,
              hourly_rate: savedHourlyRate,
              weekly_rate: savedWeeklyRate,
              employee_type: savedType,
            };
            if (res.data.profile_picture) {
              updatedUser.profile_picture = res.data.profile_picture;
            }
            localStorage.setItem('user', JSON.stringify(updatedUser));
            window.dispatchEvent(new Event('userUpdated'));
          }

          if (selectedEmployeeForView && String(selectedEmployeeForView.id) === String(editingId)) {
            setSelectedEmployeeForView((prev) => ({
              ...prev,
              ...formData,
              hourly_rate: savedHourlyRate,
              weekly_rate: savedWeeklyRate,
              employee_type: savedType,
            }));
          }
        }

        setFormData(INITIAL_FORM);
        setProfilePictureFile(null);
        setPreviewImage(null);
        setGovIdFile(null);
        setEditingId(null);
        setIsModalOpen(false);
        fetchEmployees();
        addNotification({
          type: 'success',
          message: editingId ? 'Employee updated successfully' : 'Employee created successfully',
        });
      } else {
        setFormError(res.data.message || 'An error occurred during save.');
      }
    } catch (err) {
      console.error(err);
      setFormError('Network or server error.');
    }
    setLoading(false);
  };

  const handleEditClick = (emp) => {
    setFormError('');
    let pCode = '+1';
    let pNum = '';
    if (emp.phone) {
      if (emp.phone.startsWith('+63 ')) {
        pCode = '+63';
        pNum = emp.phone.substring(4);
      } else if (emp.phone.startsWith('+1 ')) {
        pCode = '+1';
        pNum = emp.phone.substring(3);
      } else {
        pNum = emp.phone;
      }
    }

    const isFixed = (emp.employee_type || '').toLowerCase() === 'fixed';
    setFormData({
      username: emp.username || '',
      password: '',
      full_name: emp.full_name || '',
      hourly_rate:
        emp.hourly_rate !== undefined && emp.hourly_rate !== null
          ? parseFloat(emp.hourly_rate) === 0
            ? ''
            : emp.hourly_rate
          : '',
      weekly_rate:
        emp.weekly_rate !== undefined && emp.weekly_rate !== null
          ? parseFloat(emp.weekly_rate) === 0
            ? ''
            : emp.weekly_rate
          : '',
      role: emp.role || 'user',
      email: emp.email || '',
      phone_code: pCode,
      phone_number: pNum,
      address: emp.address || '',
      id_number: emp.id_number || '',
      sex: emp.sex || '',
      is_active: emp.is_active !== undefined ? parseInt(emp.is_active, 10) : 1,
      leave_credits: emp.leave_credits !== undefined ? parseInt(emp.leave_credits, 10) : 0,
      employee_type: isFixed ? 'Fixed' : 'Timed',
    });
    setProfilePictureFile(null);
    setPreviewImage(emp.profile_picture || null);
    setEditingId(emp.id);
    setActiveModalTab('profile');
    setIsModalOpen(true);
  };

  const toggleForm = () => {
    setFormError('');
    if (editingId) {
      setFormData(INITIAL_FORM);
      setEditingId(null);
    }
    setPreviewImage(null);
    setProfilePictureFile(null);
    setGovIdFile(null);
    setActiveModalTab('profile');
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setFormError('');
    setShowPassword(false);
    setIsModalOpen(false);
    setTimeout(() => {
      setFormData(INITIAL_FORM);
      setProfilePictureFile(null);
      setPreviewImage(null);
      setEditingId(null);
    }, 200);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this employee?')) return;
    try {
      await axios.delete(`${API_BASE}/employees.php?id=${id}`);
      fetchEmployees();
      addNotification({ type: 'success', message: 'Employee deleted.' });
    } catch (err) {
      console.error(err);
      addNotification({ type: 'error', message: 'Failed to delete employee.' });
    }
  };

  const handleViewDetails = async (emp) => {
    setSelectedEmployeeForView(emp);
    setDetailsLoading(true);
    setActiveTab('profile');
    try {
      const dtrRes = await axios.get(`${API_BASE}/dtr.php?action=get_records&user_id=${emp.id}`);
      if (dtrRes.data.status === 'success') {
        setEmployeeDtrRecords(dtrRes.data.data);
      }
    } catch (err) {
      console.error(err);
    }
    setDetailsLoading(false);
  };

  const closeDetailsModal = () => {
    setSelectedEmployeeForView(null);
    setGovIdForm({ id_type: '', id_number: '', file: null });
    setTimeout(() => {
      setEmployeeDtrRecords([]);
      setEmployeeGovIds([]);
    }, 300);
  };

  const handleExport = () => {
    if (filteredEmployees.length === 0) {
      addNotification({ type: 'warning', message: 'No employees to export.' });
      return;
    }

    const headers = ['Employee ID', 'Full Name', 'Username', 'Role', 'Type', 'Email', 'Phone', 'Address', 'Rate'];
    const csvRows = [headers.join(',')];

    filteredEmployees.forEach((emp) => {
      const row = [
        `EMP-${String(emp.id).padStart(4, '0')}`,
        `"${(emp.full_name || '').replace(/"/g, '""')}"`,
        `"${(emp.username || '').replace(/"/g, '""')}"`,
        `"${emp.role || 'user'}"`,
        `"${emp.employee_type || 'Timed'}"`,
        `"${(emp.email || '').replace(/"/g, '""')}"`,
        `"${(emp.phone || '').replace(/"/g, '""')}"`,
        `"${(emp.address || '').replace(/"/g, '""')}"`,
        `${(emp.employee_type || '').toLowerCase() === 'fixed' ? emp.weekly_rate || 0 : emp.hourly_rate || 0}`,
      ];
      csvRows.push(row.join(','));
    });

    const csvContent = csvRows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `employees_export_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addNotification({ type: 'success', message: 'Export completed successfully.' });
  };

  if (user?.role !== 'admin') {
    return (
      <div className="page-container">
        <h2>Access Denied</h2>
        <p>You do not have permission to view this page.</p>
      </div>
    );
  }

  const getInitials = (name) => {
    if (!name) return 'U';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return name.trim().substring(0, 2).toUpperCase();
  };

  const renderProfilePicture = (pic) => {
    if (!pic) return null;
    if (pic.startsWith('http') || pic.startsWith('data:image')) return pic;
    if (pic.startsWith('img/')) return `/${pic}`;
    return `${API_BASE.replace('/api', '')}/${pic}`;
  };

  const formatRate = (emp) => {
    const isFixed = (emp.employee_type || '').toLowerCase() === 'fixed';
    const val = isFixed ? parseFloat(emp.weekly_rate) : parseFloat(emp.hourly_rate);
    if (!val || Number.isNaN(val) || val === 0) return '—';
    return isFixed ? `$${val.toFixed(2)}/wk` : `$${val.toFixed(2)}/hr`;
  };

  const renderAvatar = (emp, sizeClass = 'user-avatar') => {
    const name = (emp.full_name || emp.username || 'User').trim();
    const imgUrl = renderProfilePicture(emp.profile_picture);
    const showImg = Boolean(imgUrl) && !brokenAvatars[emp.id];
    const online = isEmployeeOnline(emp.last_active);

    return (
      <div className="mgmt-avatar-wrap">
        <div className={sizeClass} style={{ background: showImg ? 'none' : getAvatarGradient(name) }}>
          {showImg ? (
            <img
              src={imgUrl}
              alt={name}
              className="user-avatar-img"
              onError={() => setBrokenAvatars((prev) => ({ ...prev, [emp.id]: true }))}
            />
          ) : (
            <span>{getInitials(name)}</span>
          )}
        </div>
        <span
          className={`mgmt-presence-dot ${online ? 'online' : 'offline'}`}
          title={online ? 'Online recently' : 'Offline'}
        />
      </div>
    );
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' || roleFilter !== 'all' || typeFilter !== 'all' || statusFilter !== 'all';

  return (
    <div className="page-container mgmt-container fade-in">
      {/* Header Banner */}
      <section className="mgmt-hero-card">
        <div className="mgmt-hero-text">
          <div className="mgmt-eyebrow">
            <Users size={14} /> Workforce Directory
          </div>
          <h1 className="mgmt-title">Employee Management</h1>
          <p className="mgmt-subtitle">
            Manage team accounts, pay structures, leave allocations, and government ID records.
          </p>
        </div>

        <div className="mgmt-hero-actions">
          <button type="button" className="btn btn-outline mgmt-btn export-btn" onClick={handleExport}>
            <Download size={16} /> Export CSV
          </button>
          <button type="button" className="btn btn-primary mgmt-btn" onClick={toggleForm}>
            <UserPlus size={16} /> New User
          </button>
        </div>
      </section>

      {/* KPI Summary Strip */}
      <section className="mgmt-kpi-grid">
        <article className="mgmt-kpi-card">
          <div className="mgmt-kpi-top">
            <span>Total Accounts</span>
            <span className="mgmt-kpi-icon tone-blue">
              <Users size={15} />
            </span>
          </div>
          <strong className="mgmt-kpi-value">{stats.total}</strong>
          <span className="mgmt-kpi-meta">
            {stats.staff} employees · {stats.admins} admins
          </span>
        </article>

        <article className="mgmt-kpi-card">
          <div className="mgmt-kpi-top">
            <span>Active Status</span>
            <span className="mgmt-kpi-icon tone-emerald">
              <UserCheck size={15} />
            </span>
          </div>
          <strong className="mgmt-kpi-value">{stats.active}</strong>
          <span className="mgmt-kpi-meta">
            {stats.online} online recently · {stats.inactive} deactivated
          </span>
        </article>

        <article className="mgmt-kpi-card">
          <div className="mgmt-kpi-top">
            <span>Timed (Hourly)</span>
            <span className="mgmt-kpi-icon tone-cyan">
              <Clock size={15} />
            </span>
          </div>
          <strong className="mgmt-kpi-value">{stats.timed}</strong>
          <span className="mgmt-kpi-meta">Hourly attendance tracking</span>
        </article>

        <article className="mgmt-kpi-card">
          <div className="mgmt-kpi-top">
            <span>Fixed (Weekly)</span>
            <span className="mgmt-kpi-icon tone-violet">
              <ShieldCheck size={15} />
            </span>
          </div>
          <strong className="mgmt-kpi-value">{stats.fixed}</strong>
          <span className="mgmt-kpi-meta">Salaried weekly schedule</span>
        </article>
      </section>

      {/* Filter & View Controls */}
      <section className="mgmt-toolbar">
        <div className="mgmt-toolbar-left">
          <div className="mgmt-search-box">
            <Search size={16} className="search-icon" />
            <input
              type="text"
              placeholder="Search name, @username, email, or ID..."
              className="mgmt-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="mgmt-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="mgmt-select-wrap">
            <select
              className="mgmt-filter-select"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              aria-label="Filter by role"
            >
              <option value="all">All Roles</option>
              <option value="admin">Admin</option>
              <option value="user">Employee</option>
            </select>
            <ChevronDown size={14} className="mgmt-select-chevron" />
          </div>

          <div className="mgmt-select-wrap">
            <select
              className="mgmt-filter-select"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by employee type"
            >
              <option value="all">All Types</option>
              <option value="Timed">Timed</option>
              <option value="Fixed">Fixed</option>
            </select>
            <ChevronDown size={14} className="mgmt-select-chevron" />
          </div>

          <div className="mgmt-select-wrap">
            <select
              className="mgmt-filter-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Deactivated</option>
            </select>
            <ChevronDown size={14} className="mgmt-select-chevron" />
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              className="mgmt-reset-btn"
              onClick={() => {
                setSearchQuery('');
                setRoleFilter('all');
                setTypeFilter('all');
                setStatusFilter('all');
              }}
            >
              Reset
            </button>
          )}
        </div>

        <div className="mgmt-toolbar-right">
          <span className="mgmt-results-count">
            Showing {filteredEmployees.length} of {employees.length}
          </span>

          <div className="view-mode-toggle" role="group" aria-label="View mode">
            <button
              type="button"
              className={`view-toggle-btn ${viewMode === 'table' ? 'active' : ''}`}
              onClick={() => setViewMode('table')}
              title="Table View"
              aria-label="Table View"
            >
              <List size={16} />
            </button>
            <button
              type="button"
              className={`view-toggle-btn ${viewMode === 'card' ? 'active' : ''}`}
              onClick={() => setViewMode('card')}
              title="Card View"
              aria-label="Card View"
            >
              <LayoutGrid size={16} />
            </button>
          </div>
        </div>
      </section>

      {/* Main Directory Table / Cards */}
      <div className="mgmt-table-container">
        {viewMode === 'table' ? (
          <div className="table-responsive">
            <table className="mgmt-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Role</th>
                  <th>Type</th>
                  <th>Rate</th>
                  <th>Contact</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredEmployees.length > 0 ? (
                  filteredEmployees.map((emp) => {
                    const empName = (emp.full_name || emp.username || 'User').trim();
                    const isFixed = (emp.employee_type || '').toLowerCase() === 'fixed';
                    const isInactive = parseInt(emp.is_active ?? 1, 10) === 0;
                    const rateDisplay = formatRate(emp);

                    return (
                      <tr
                        key={emp.id}
                        className="clickable-row"
                        onClick={() => handleViewDetails(emp)}
                      >
                        <td data-label="Employee" className="employee-info-cell">
                          <div className="user-cell">
                            {renderAvatar(emp, 'user-avatar')}
                            <div className="user-info">
                              <span className="user-name">{empName}</span>
                              <span className="user-submeta">
                                @{emp.username} · EMP-{String(emp.id).padStart(4, '0')}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td data-label="Role">
                          <span className={`mgmt-role-badge ${emp.role}`}>
                            {emp.role === 'admin' ? <Crown size={12} /> : <Users size={12} />}
                            {emp.role === 'admin' ? 'Admin' : 'Employee'}
                          </span>
                        </td>
                        <td data-label="Type">
                          <span className={`mgmt-type-pill ${isFixed ? 'fixed' : 'timed'}`}>
                            {isFixed ? 'Fixed' : 'Timed'}
                          </span>
                        </td>
                        <td data-label="Rate" className="rate-cell">
                          {emp.role === 'admin' ? (
                            <span className="muted-dash">—</span>
                          ) : rateDisplay === '—' ? (
                            <span className="muted-dash">—</span>
                          ) : (
                            <span className="rate-value">{rateDisplay}</span>
                          )}
                        </td>
                        <td data-label="Contact" className="contact-cell">
                          {emp.email || emp.phone ? (
                            <div className="contact-stack">
                              {emp.email && (
                                <span className="contact-line" title={emp.email}>
                                  <Mail size={12} />
                                  <span className="contact-text">{emp.email}</span>
                                </span>
                              )}
                              {emp.phone && (
                                <span className="contact-line muted" title={emp.phone}>
                                  <Phone size={12} />
                                  <span className="contact-text">{emp.phone}</span>
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="muted-dash">—</span>
                          )}
                        </td>
                        <td data-label="Status">
                          {isInactive ? (
                            <span className="status-badge-inactive">
                              <X size={12} /> Deactivated
                            </span>
                          ) : (
                            <span className="status-badge-active">
                              <CheckCircle size={12} /> Active
                            </span>
                          )}
                        </td>
                        <td data-label="Actions" className="actions-cell">
                          <div className="action-buttons">
                            <button
                              type="button"
                              className="mgmt-action-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleEditClick(emp);
                              }}
                              title="Edit User"
                            >
                              <Edit2 size={15} />
                            </button>
                            <button
                              type="button"
                              className="mgmt-action-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleViewDetails(emp);
                              }}
                              title="User Details"
                            >
                              <Briefcase size={15} />
                            </button>
                            <button
                              type="button"
                              className="mgmt-action-btn delete-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDelete(emp.id);
                              }}
                              title="Delete User"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="7" className="empty-state">
                      No employees found matching your filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mgmt-grid">
            {filteredEmployees.length > 0 ? (
              filteredEmployees.map((emp, index) => {
                const empName = (emp.full_name || emp.username || 'User').trim();
                const isFixed = (emp.employee_type || '').toLowerCase() === 'fixed';
                const isInactive = parseInt(emp.is_active ?? 1, 10) === 0;
                const rateDisplay = formatRate(emp);

                return (
                  <article
                    key={emp.id}
                    className="mgmt-card"
                    onClick={() => handleViewDetails(emp)}
                    style={{ animationDelay: `${Math.min(index * 0.04, 0.35)}s` }}
                  >
                    <div className="mgmt-card-header">
                      {renderAvatar(emp, 'mgmt-card-avatar')}
                      <div className="mgmt-card-actions">
                        <button
                          type="button"
                          className="mgmt-action-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEditClick(emp);
                          }}
                          title="Edit User"
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          className="mgmt-action-btn delete-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(emp.id);
                          }}
                          title="Delete User"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="mgmt-card-info">
                      <h3>{empName}</h3>
                      <p className="mgmt-card-handle">
                        @{emp.username} · EMP-{String(emp.id).padStart(4, '0')}
                      </p>

                      <div className="mgmt-card-badges">
                        <span className={`mgmt-role-badge ${emp.role}`}>
                          {emp.role === 'admin' ? <Crown size={11} /> : <Users size={11} />}
                          {emp.role === 'admin' ? 'Admin' : 'Employee'}
                        </span>
                        <span className={`mgmt-type-pill ${isFixed ? 'fixed' : 'timed'}`}>
                          {isFixed ? 'Fixed' : 'Timed'}
                        </span>
                      </div>

                      <div className="mgmt-card-meta">
                        <div className="mgmt-card-meta-row">
                          <span>Compensation</span>
                          <strong>{emp.role === 'admin' ? '—' : rateDisplay}</strong>
                        </div>
                        <div className="mgmt-card-meta-row">
                          <span>Email</span>
                          <strong title={emp.email || ''}>{emp.email || '—'}</strong>
                        </div>
                      </div>
                    </div>

                    <div className="mgmt-card-footer">
                      {isInactive ? (
                        <span className="status-badge-inactive">
                          <X size={12} /> Deactivated
                        </span>
                      ) : (
                        <span className="status-badge-active">
                          <CheckCircle size={12} /> Active
                        </span>
                      )}
                      <span className="mgmt-card-view-link">View profile →</span>
                    </div>
                  </article>
                );
              })
            ) : (
              <div className="empty-state" style={{ gridColumn: '1 / -1' }}>
                No employees found matching your filters.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Add / Edit Employee Modal */}
      {isModalOpen && (
        <div className="modal-overlay" onClick={closeModal}>
          <div
            className="modal-content glass mgmt-edit-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mgmt-modal-sidebar">
              <div className="mgmt-modal-sidebar-head">
                <h3 className="modal-title">{editingId ? 'Edit Employee' : 'Add Employee'}</h3>
              </div>

              <div className="modal-avatar-section">
                <div className="modal-avatar-preview">
                  {previewImage ? (
                    <img src={renderProfilePicture(previewImage)} alt="Preview" />
                  ) : (
                    <User size={32} style={{ opacity: 0.4 }} />
                  )}
                </div>
                <label className="modal-avatar-upload">
                  Change Picture
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImageChange} />
                </label>
              </div>

              <div className="mgmt-modal-nav">
                {[
                  { id: 'profile', label: formData.role === 'admin' ? 'Profile Details' : 'Personal Details' },
                  ...(formData.role === 'admin'
                    ? []
                    : [
                        { id: 'rate', label: 'Compensation & Rates' },
                        { id: 'government', label: 'Government ID' },
                      ]),
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveModalTab(tab.id)}
                    className={`mgmt-modal-tab-btn ${activeModalTab === tab.id ? 'active' : ''}`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mgmt-modal-main">
              <div className="mgmt-modal-topbar">
                <button type="button" className="modal-close-btn" onClick={closeModal}>
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="mgmt-modal-form">
                {activeModalTab === 'profile' && (
                  <div className="form-section animate-panel">
                    <h4 className="mgmt-modal-section-title">
                      {formData.role === 'admin' ? 'Profile Details' : 'Personal Details'}
                    </h4>
                    <div className="mgmt-form-grid">
                      <div className="modal-field">
                        <label>Full Name</label>
                        <input
                          type="text"
                          className="input-field"
                          value={formData.full_name}
                          onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                          required
                        />
                      </div>
                      <div className="modal-field">
                        <label>Username</label>
                        <input
                          type="text"
                          className="input-field"
                          value={formData.username}
                          onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                          required
                        />
                      </div>
                      <div className="modal-field">
                        <label>Sex</label>
                        <select
                          className="input-field"
                          value={formData.sex}
                          onChange={(e) => setFormData({ ...formData, sex: e.target.value })}
                        >
                          <option value="">Select Sex</option>
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>
                      <div className="modal-field">
                        <label>Role</label>
                        <select
                          className="input-field"
                          value={formData.role}
                          onChange={(e) => {
                            const newRole = e.target.value;
                            setFormData({ ...formData, role: newRole });
                            if (newRole === 'admin' && activeModalTab !== 'profile') {
                              setActiveModalTab('profile');
                            }
                          }}
                        >
                          <option value="user">Employee</option>
                          <option value="admin">Admin</option>
                        </select>
                      </div>
                      <div className="modal-field">
                        <label>Employee Type</label>
                        <select
                          className="input-field"
                          value={formData.employee_type}
                          onChange={(e) => setFormData({ ...formData, employee_type: e.target.value })}
                        >
                          <option value="Timed">Timed</option>
                          <option value="Fixed">Fixed</option>
                        </select>
                      </div>
                      {formData.role !== 'admin' && (
                        <div className="modal-field">
                          <label>
                            {(formData.employee_type || '').toLowerCase() === 'fixed'
                              ? 'Weekly Rate ($)'
                              : 'Hourly Rate ($)'}
                          </label>
                          {(formData.employee_type || '').toLowerCase() === 'fixed' ? (
                            <input
                              type="number"
                              step="0.01"
                              className="input-field"
                              placeholder="0.00"
                              value={formData.weekly_rate}
                              onChange={(e) => setFormData({ ...formData, weekly_rate: e.target.value })}
                            />
                          ) : (
                            <input
                              type="number"
                              step="0.01"
                              className="input-field"
                              placeholder="0.00"
                              value={formData.hourly_rate}
                              onChange={(e) => setFormData({ ...formData, hourly_rate: e.target.value })}
                            />
                          )}
                        </div>
                      )}
                      <div className="modal-field">
                        <label>Email Address</label>
                        <input
                          type="email"
                          className="input-field"
                          value={formData.email}
                          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        />
                      </div>
                      <div className="modal-field">
                        <label>Phone Number</label>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <select
                            className="input-field"
                            style={{ width: '104px', flexShrink: 0, padding: '10px 8px' }}
                            value={formData.phone_code}
                            onChange={(e) => setFormData({ ...formData, phone_code: e.target.value })}
                          >
                            <option value="+1">US (+1)</option>
                            <option value="+63">PH (+63)</option>
                          </select>
                          <input
                            type="text"
                            className="input-field"
                            placeholder="000-000-0000"
                            value={formData.phone_number}
                            onChange={handlePhoneChange}
                          />
                        </div>
                      </div>
                      <div className="modal-field" style={{ gridColumn: '1 / -1' }}>
                        <label>Address</label>
                        <input
                          type="text"
                          className="input-field"
                          value={formData.address}
                          onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="modal-field" style={{ marginTop: '12px' }}>
                      <label>
                        Password{' '}
                        {editingId && <span className="field-hint">(leave blank to keep current)</span>}
                      </label>
                      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          className="input-field"
                          style={{ paddingRight: '40px', width: '100%' }}
                          value={formData.password}
                          onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="mgmt-password-toggle"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {activeModalTab === 'rate' && formData.role !== 'admin' && (
                  <div className="form-section animate-panel">
                    <h4 className="mgmt-modal-section-title">Rate & Benefits</h4>
                    <div className="modal-field">
                      {(formData.employee_type || '').toLowerCase() === 'fixed' ? (
                        <>
                          <label>Weekly Rate ($)</label>
                          <input
                            type="number"
                            step="0.01"
                            className="input-field"
                            placeholder="0.00"
                            value={formData.weekly_rate}
                            onChange={(e) => setFormData({ ...formData, weekly_rate: e.target.value })}
                          />
                        </>
                      ) : (
                        <>
                          <label>Hourly Rate ($)</label>
                          <input
                            type="number"
                            step="0.01"
                            className="input-field"
                            placeholder="0.00"
                            value={formData.hourly_rate}
                            onChange={(e) => setFormData({ ...formData, hourly_rate: e.target.value })}
                          />
                        </>
                      )}
                    </div>
                    <div className="modal-field" style={{ marginTop: '14px' }}>
                      <label>Leave Credits (Days/Year)</label>
                      <input
                        type="number"
                        min="0"
                        className="input-field"
                        value={formData.leave_credits}
                        onChange={(e) => setFormData({ ...formData, leave_credits: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                {activeModalTab === 'government' && formData.role !== 'admin' && (
                  <div className="form-section animate-panel">
                    <h4 className="mgmt-modal-section-title">Government ID</h4>
                    <div className="modal-field">
                      <label>Government ID Number</label>
                      <input
                        type="text"
                        className="input-field"
                        value={formData.id_number}
                        onChange={(e) => setFormData({ ...formData, id_number: e.target.value })}
                      />
                    </div>
                    <div className="modal-field" style={{ marginTop: '14px' }}>
                      <label>Upload Government ID</label>
                      <input
                        type="file"
                        className="input-field"
                        onChange={(e) => setGovIdFile(e.target.files[0])}
                      />
                    </div>
                  </div>
                )}

                <div className="mgmt-modal-footer">
                  {formError && <div className="mgmt-form-error">{formError}</div>}
                  {editingId && (
                    <button
                      type="button"
                      className={`btn mgmt-status-toggle-btn ${formData.is_active ? 'deactivate' : 'activate'}`}
                      onClick={() => setFormData({ ...formData, is_active: formData.is_active ? 0 : 1 })}
                    >
                      {formData.is_active ? 'Deactivate User' : 'Activate User'}
                    </button>
                  )}
                  <button type="button" className="btn btn-ghost" onClick={closeModal}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={loading}>
                    {loading ? (
                      <>
                        <span className="spinner"></span> Saving...
                      </>
                    ) : editingId ? (
                      'Update Employee'
                    ) : (
                      'Save Employee'
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Employee Details Modal */}
      {selectedEmployeeForView && (
        <div className="modal-overlay" onClick={closeDetailsModal}>
          <div className="modal-content glass details-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="details-header-info">
                {renderAvatar(selectedEmployeeForView, 'avatar-large')}
                <div>
                  <h3 className="modal-title">
                    {(selectedEmployeeForView.full_name || selectedEmployeeForView.username).trim()}
                  </h3>
                  <div className="emp-badges">
                    <span className={`role-badge ${selectedEmployeeForView.role}`}>
                      {selectedEmployeeForView.role === 'admin' ? (
                        <Crown size={12} />
                      ) : (
                        <Briefcase size={12} />
                      )}{' '}
                      {selectedEmployeeForView.role === 'admin' ? 'Admin' : 'Employee'}
                    </span>
                    {selectedEmployeeForView.role !== 'admin' && (
                      <span className="rate-badge">
                        <DollarSign size={12} /> {formatRate(selectedEmployeeForView)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button type="button" className="modal-close-btn" onClick={closeDetailsModal}>
                <X size={20} />
              </button>
            </div>

            <div className="details-tabs">
              <button
                type="button"
                className={`tab-btn ${activeTab === 'profile' ? 'active' : ''}`}
                onClick={() => setActiveTab('profile')}
              >
                <User size={16} /> Profile
              </button>
              {selectedEmployeeForView.role !== 'admin' && (
                <button
                  type="button"
                  className={`tab-btn ${activeTab === 'government' ? 'active' : ''}`}
                  onClick={() => setActiveTab('government')}
                >
                  <FileText size={16} /> Gov ID
                </button>
              )}
              <button
                type="button"
                className={`tab-btn ${activeTab === 'dtr' ? 'active' : ''}`}
                onClick={() => setActiveTab('dtr')}
              >
                <Clock size={16} /> DTR Records
              </button>
            </div>

            <div className="details-body">
              {detailsLoading ? (
                <div className="loading-state">Loading data...</div>
              ) : (
                <>
                  {activeTab === 'profile' && (
                    <div className="details-info-panel animate-panel">
                      <div className="info-grid">
                        <div className="info-group">
                          <label>Employee ID</label>
                          <p>EMP-{String(selectedEmployeeForView.id).padStart(4, '0')}</p>
                        </div>
                        <div className="info-group">
                          <label>Full Name</label>
                          <p>{selectedEmployeeForView.full_name || '—'}</p>
                        </div>
                        <div className="info-group">
                          <label>Username</label>
                          <p>{selectedEmployeeForView.username || '—'}</p>
                        </div>
                        <div className="info-group">
                          <label>Email Address</label>
                          <p>{selectedEmployeeForView.email || '—'}</p>
                        </div>
                        <div className="info-group">
                          <label>Phone Number</label>
                          <p>{selectedEmployeeForView.phone || '—'}</p>
                        </div>
                        <div className="info-group">
                          <label>Sex</label>
                          <p>{selectedEmployeeForView.sex || '—'}</p>
                        </div>
                        <div className="info-group">
                          <label>Address</label>
                          <p>{selectedEmployeeForView.address || '—'}</p>
                        </div>
                        <div className="info-group">
                          <label>Role</label>
                          <p>{selectedEmployeeForView.role === 'admin' ? 'Administrator' : 'Employee'}</p>
                        </div>
                        <div className="info-group">
                          <label>Employee Type</label>
                          <p>
                            {(selectedEmployeeForView.employee_type || '').toLowerCase() === 'fixed'
                              ? 'Fixed'
                              : 'Timed'}
                          </p>
                        </div>
                        {selectedEmployeeForView.role !== 'admin' && (
                          <div className="info-group">
                            <label>
                              {(selectedEmployeeForView.employee_type || '').toLowerCase() === 'fixed'
                                ? 'Weekly Rate'
                                : 'Hourly Rate'}
                            </label>
                            <p className="highlight-text">{formatRate(selectedEmployeeForView)}</p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {activeTab === 'government' && selectedEmployeeForView.role !== 'admin' && (
                    <div className="details-info-panel animate-panel">
                      <div className="upload-gov-id-section">
                        <h4>Upload New Government ID</h4>
                        <form onSubmit={handleGovIdUpload} className="gov-id-upload-form">
                          <div className="modal-field">
                            <label>ID Type (e.g. Passport, Driver&apos;s License)</label>
                            <input
                              type="text"
                              className="input-field"
                              placeholder="Driver's License"
                              value={govIdForm.id_type}
                              onChange={(e) => setGovIdForm({ ...govIdForm, id_type: e.target.value })}
                              required
                            />
                          </div>
                          <div className="modal-field">
                            <label>ID Number</label>
                            <input
                              type="text"
                              className="input-field"
                              placeholder="XXX-XXXX-XXXX"
                              value={govIdForm.id_number}
                              onChange={(e) => setGovIdForm({ ...govIdForm, id_number: e.target.value })}
                              required
                            />
                          </div>
                          <div className="modal-field" style={{ gridColumn: '1 / -1' }}>
                            <label>ID Picture</label>
                            <input
                              type="file"
                              className="input-field"
                              accept="image/jpeg, image/png, image/gif, application/pdf"
                              onChange={(e) => setGovIdForm({ ...govIdForm, file: e.target.files[0] })}
                              required
                              style={{ padding: '8px' }}
                            />
                          </div>
                          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
                            <button
                              type="submit"
                              className="modal-submit-btn"
                              disabled={govIdUploading}
                              style={{ width: 'auto', padding: '10px 24px' }}
                            >
                              {govIdUploading ? 'Uploading...' : 'Upload ID'}
                            </button>
                          </div>
                        </form>
                      </div>

                      <h4 style={{ marginBottom: '14px', fontSize: '0.95rem', color: 'var(--text-main)' }}>
                        Uploaded Government IDs
                      </h4>
                      {employeeGovIds.length === 0 ? (
                        <div className="gov-id-empty">No Government IDs found for this employee.</div>
                      ) : (
                        <div className="gov-id-grid">
                          {employeeGovIds.map((idRec) => {
                            const fileUrl = idRec.file_path.startsWith('img/')
                              ? `/${idRec.file_path}`
                              : `${API_BASE.replace('/api', '') === '' ? '/backend' : API_BASE.replace('/api', '')}/${idRec.file_path}`;
                            return (
                              <div key={idRec.id} className="gov-id-card">
                                <div className="gov-id-card-top">
                                  <div className="gov-id-type">
                                    <FileText size={16} />
                                    <span>{idRec.id_type}</span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteGovId(idRec.id)}
                                    className="gov-id-del-btn"
                                    aria-label="Delete ID"
                                  >
                                    <X size={15} />
                                  </button>
                                </div>
                                <div className="gov-id-meta">
                                  <div>
                                    <span>ID Number</span>
                                    <strong>{idRec.id_number}</strong>
                                  </div>
                                  <div style={{ textAlign: 'right' }}>
                                    <span>Date</span>
                                    <strong>{formatDateShort(idRec.uploaded_at)}</strong>
                                  </div>
                                </div>
                                <div className="gov-id-preview">
                                  <div
                                    className="gov-id-preview-bg"
                                    style={{ backgroundImage: `url(${fileUrl})` }}
                                  />
                                  <a
                                    href={fileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="gov-id-view-btn"
                                  >
                                    <Eye size={16} /> View Full File
                                  </a>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === 'dtr' && (
                    <div className="table-responsive">
                      <table className="premium-table small-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Time In</th>
                            <th>Time Out</th>
                            <th>Hours</th>
                            <th>Earnings</th>
                          </tr>
                        </thead>
                        <tbody>
                          {employeeDtrRecords.length > 0 ? (
                            employeeDtrRecords.map((record) => (
                              <tr key={record.id}>
                                <td>{formatDateShort(record.date)}</td>
                                <td>{formatTime12h(record.am_in)}</td>
                                <td>{formatTime12h(record.pm_out)}</td>
                                <td>{record.total_hours || '0.00'}</td>
                                <td>${record.earnings || '0.00'}</td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan="5" className="empty-cell">
                                No DTR records found.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EmployeeManagement;
