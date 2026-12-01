import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { Calendar as CalendarIcon, Search, Plus, X, Edit2, Trash2, ChevronUp, ChevronDown, ChevronsUpDown, Users, Tag } from 'lucide-react';
import './CalendarPage.css';
import './ScheduleTrackerPage.css';
import API_BASE from '../../config/api';

const ScheduleTrackerPage = () => {
  const [events, setEvents] = useState([]);
  const [filteredEvents, setFilteredEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  });
  const [sortConfig, setSortConfig] = useState({ key: null, direction: 'asc' });
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  const user = JSON.parse(localStorage.getItem('user'));

  // New Schedule State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [allEmployees, setAllEmployees] = useState([]);

  // Utility to get today's date in YYYY-MM-DD format
  const getTodayDate = () => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const [formData, setFormData] = useState({
    user_id: '',
    event_date: '',
    event_type: 'WS',
    title: '',
    description: ''
  });
  const [editingEventId, setEditingEventId] = useState(null);

  useEffect(() => {
    fetchSchedules();
    fetchEmployees();
  }, []);

  useEffect(() => {
    let filtered = [...events];
    
    // Filter by Month
    if (selectedMonth) {
      filtered = filtered.filter(evt => {
        if (!evt.event_date) return false;
        return evt.event_date.startsWith(selectedMonth);
      });
    }

    if (selectedEmployee) {
      filtered = filtered.filter(evt => evt.user_name === selectedEmployee);
    }
    if (selectedCategory) {
      filtered = filtered.filter(evt => evt.event_type === selectedCategory);
    }
    if (searchTerm) {
      const lowercasedTerm = searchTerm.toLowerCase();
      filtered = filtered.filter(evt => 
        evt.user_name.toLowerCase().includes(lowercasedTerm) ||
        evt.title.toLowerCase().includes(lowercasedTerm) ||
        evt.event_type.toLowerCase().includes(lowercasedTerm)
      );
    }

    if (sortConfig.key) {
      filtered.sort((a, b) => {
        if (sortConfig.key === 'employee') {
          return sortConfig.direction === 'asc' 
            ? a.user_name.localeCompare(b.user_name)
            : b.user_name.localeCompare(a.user_name);
        }
        if (sortConfig.key === 'date') {
          const dateA = new Date(a.event_date);
          const dateB = new Date(b.event_date);
          return sortConfig.direction === 'asc' 
            ? dateA - dateB
            : dateB - dateA;
        }
        return 0;
      });
    }

    setFilteredEvents(filtered);
    setCurrentPage(1);
  }, [searchTerm, selectedEmployee, selectedCategory, events, sortConfig, selectedMonth]);

  // Pagination calculations
  const indexOfLastItem = currentPage * itemsPerPage;
  const indexOfFirstItem = indexOfLastItem - itemsPerPage;
  const currentItems = filteredEvents.slice(indexOfFirstItem, indexOfLastItem);
  const totalPages = Math.ceil(filteredEvents.length / itemsPerPage);

  const paginate = (pageNumber) => setCurrentPage(pageNumber);

  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const uniqueEmployees = [...new Set(events.map(e => e.user_name))];
  const uniqueCategories = [...new Set(events.map(e => e.event_type))];

  const renderProfilePicture = (path) => {
    if (!path) return null;
    if (path.startsWith('http') || path.startsWith('data:image')) return path;
    if (path.startsWith('img/')) return `/${path}`;
    return `${API_BASE.replace('/api', '')}/${path}`;
  };

  const getStatusBadge = (evt) => {
    switch (evt.status) {
      case 'approved':
        return (
          <span className="st-status-pill is-approved">
            <span className="status-dot approved" style={{ marginRight: 0 }}></span>
            Approved {evt.approved_by_name ? `by ${evt.approved_by_name}` : ''}
          </span>
        );
      case 'rejected':
        return <span className="st-status-pill is-rejected">Rejected</span>;
      case 'pending':
        return (
          <span className="st-status-pill is-pending">
            <span className="status-dot pending" style={{ marginRight: 0 }}></span>
            Pending
          </span>
        );
      case 'cancelled':
      case 'canceled':
        return <span className="st-status-pill is-cancelled">Cancelled</span>;
      default:
        return <span style={{ textTransform: 'capitalize' }}>{evt.status}</span>;
    }
  };

  const fetchSchedules = async () => {
    try {
      const res = await axios.get(`${API_BASE}/calendar.php?role=admin&user_id=${user.id}&source=tracker`);
      if (res.data.status === 'success') {
        // Show WS and VL, exclude SL/PDO (managed through separate modules) and any cancelled schedules
        const allEvents = res.data.data.filter(evt => {
          if (evt.status === 'rejected') return false;
          if (evt.event_type === 'SL' || evt.event_type === 'PDO') return false;

          const typeLower = (evt.event_type || '').toLowerCase();
          if (typeLower === 'cancel' || typeLower === 'cancelled' || typeLower === 'canceled') return false;

          const titleLower = (evt.title || '').toLowerCase();
          if (titleLower.includes('[cancel') || titleLower.startsWith('cancelled') || titleLower.startsWith('canceled')) return false;

          return true;
        });
        setEvents(allEvents);
        setFilteredEvents(allEvents);
      }
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  const fetchEmployees = async () => {
    try {
      const res = await axios.get(`${API_BASE}/employees.php?action=list`);
      if (res.data.status === 'success') {
        setAllEmployees(res.data.data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDateChange = (e) => {
    const selectedDate = e.target.value;
    if (selectedDate) {
      if (selectedDate < getTodayDate()) {
        alert("You cannot select a past date.");
        return;
      }
      const dateObj = new Date(selectedDate + 'T00:00:00');
      const day = dateObj.getDay();
      if (day === 0 || day === 6) {
        alert("Weekends (Saturdays and Sundays) cannot be selected for schedules.");
        setFormData({ ...formData, event_date: '' });
        return;
      }
    }
    setFormData({ ...formData, event_date: selectedDate });
  };

  const handleCreateSchedule = async (e) => {
    e.preventDefault();
    try {
      if (editingEventId) {
        const res = await axios.put(`${API_BASE}/calendar.php`, {
          id: editingEventId,
          action: 'edit',
          is_admin: true,
          ...formData
        });
        if (res.data && res.data.status === 'success') {
          alert("Schedule updated successfully!");
          setIsModalOpen(false);
          setEditingEventId(null);
          setFormData({ user_id: '', event_date: '', event_type: 'WS', title: '', description: '' });
          fetchSchedules();
        } else {
          alert("Failed to update schedule. Server responded with: " + (typeof res.data === 'object' ? JSON.stringify(res.data) : res.data));
        }
      } else {
        const res = await axios.post(`${API_BASE}/calendar.php`, {
          ...formData,
          is_admin_assigning: true,
          admin_name: user.full_name
        });
        if (res.data.status === 'success') {
          alert("Schedule assigned successfully!");
          setIsModalOpen(false);
          setFormData({ user_id: '', event_date: '', event_type: 'WS', title: '', description: '' });
          fetchSchedules();
        } else {
          alert("Failed to assign schedule: " + res.data.message);
        }
      }
    } catch (err) {
      console.error(err);
      alert("Error saving schedule.");
    }
  };

  const handleEditClick = (evt) => {
    // Format date string properly for input type="date"
    const dateStr = evt.event_date ? evt.event_date.split(' ')[0] : '';
    setFormData({
      user_id: evt.user_id,
      event_date: dateStr,
      event_type: evt.event_type,
      title: evt.title,
      description: evt.description || ''
    });
    setEditingEventId(evt.id);
    setIsModalOpen(true);
  };

  const handleDelete = async (id) => {
    if (window.confirm('Are you sure you want to delete this schedule? It will be moved to the Recycle Bin.')) {
      try {
        const res = await axios.delete(`${API_BASE}/calendar.php?id=${id}&is_admin=true&user_id=${user.id}&action=soft_delete`);
        if (res.data.status === 'success') {
          fetchSchedules();
        } else {
          alert("Failed to delete: " + res.data.message);
        }
      } catch (err) {
        console.error(err);
        alert("Error deleting schedule.");
      }
    }
  };

  const handleCancelSchedule = async (id) => {
    if (!window.confirm('Are you sure you want to cancel this schedule? It will remain visible for 3 days before being fully removed.')) return;
    try {
      const res = await axios.delete(`${API_BASE}/calendar.php?id=${id}&is_admin=true&user_id=${user.id}`);
      if (res.data.status === 'success') {
        alert('Schedule cancelled. It will be fully removed after 3 days.');
        setIsModalOpen(false);
        setEditingEventId(null);
        setFormData({ user_id: '', event_date: '', event_type: 'WS', title: '', description: '' });
        fetchSchedules();
      } else {
        alert('Failed to cancel: ' + res.data.message);
      }
    } catch (err) {
      console.error(err);
      alert('Error cancelling schedule.');
    }
  };

  return (
    <div className="schedule-tracker-page">
      {/* Top Command Toolbar */}
      <header className="st-toolbar">
        <div className="st-toolbar-left">
          <div className="st-hero-icon">
            <CalendarIcon size={24} />
          </div>
          <div className="st-title-group">
            <div className="st-eyebrow-row">
              <span className="st-eyebrow-pill">
                <CalendarIcon size={12} />
                <span>Scheduling</span>
              </span>
              <span className="st-entry-count">
                {filteredEvents.length} {filteredEvents.length === 1 ? 'entry' : 'entries'}
              </span>
            </div>
            <h1 className="st-page-title">Change Schedule Tracker</h1>
            <p className="st-page-subtitle">Track schedules and leave dates for all employees.</p>
          </div>
        </div>

        <div className="st-toolbar-right">
          <button
            className="st-new-btn"
            onClick={() => {
              setEditingEventId(null);
              setFormData({ user_id: '', event_date: '', event_type: 'WS', title: '', description: '' });
              setIsModalOpen(true);
            }}
          >
            <Plus size={17} />
            <span>New Schedule</span>
          </button>
        </div>
      </header>

      {/* Filter & Search Bar */}
      <section className="st-controls-bar" aria-label="Schedule filters">
        <div className="st-search-box">
          <Search size={16} />
          <input
            type="text"
            placeholder="Search employee, title, or type..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <div className="st-filters-group">
          <div className="st-filter-control">
            <CalendarIcon size={14} />
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              aria-label="Filter by month"
            />
          </div>

          <div className="st-filter-control">
            <Users size={14} />
            <select
              value={selectedEmployee}
              onChange={(e) => setSelectedEmployee(e.target.value)}
              aria-label="Filter by employee"
            >
              <option value="">All Employees</option>
              {uniqueEmployees.map(emp => (
                <option key={emp} value={emp}>{emp}</option>
              ))}
            </select>
          </div>

          <div className="st-filter-control">
            <Tag size={14} />
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              aria-label="Filter by category"
            >
              <option value="">All Categories</option>
              {uniqueCategories.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Table Card */}
      <div className="st-table-card">
        {loading ? (
          <div className="st-loading-state">Loading schedules...</div>
        ) : (
          <>
            <div className="st-table-responsive">
              <table className="st-table">
                <thead>
                  <tr>
                    <th
                      onClick={() => handleSort('employee')}
                      className={`is-sortable ${sortConfig.key === 'employee' ? 'is-sorted' : ''}`}
                    >
                      <span className="st-th-inner">
                        <span>Employee</span>
                        {sortConfig.key === 'employee' ? (
                          sortConfig.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                        ) : (
                          <ChevronsUpDown size={14} opacity={0.4} />
                        )}
                      </span>
                    </th>
                    <th
                      onClick={() => handleSort('date')}
                      className={`is-sortable ${sortConfig.key === 'date' ? 'is-sorted' : ''}`}
                    >
                      <span className="st-th-inner">
                        <span>Date</span>
                        {sortConfig.key === 'date' ? (
                          sortConfig.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                        ) : (
                          <ChevronsUpDown size={14} opacity={0.4} />
                        )}
                      </span>
                    </th>
                    <th>Type</th>
                    <th>Title / Description</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {currentItems.length > 0 ? (
                    currentItems.map((evt) => (
                      <tr key={evt.id}>
                        <td>
                          <div className="st-employee-cell">
                            {evt.profile_picture ? (
                              <img
                                src={renderProfilePicture(evt.profile_picture)}
                                alt={evt.user_name}
                                className="st-avatar-img"
                                onError={(e) => {
                                  e.target.onerror = null;
                                  e.target.style.display = 'none';
                                  e.target.nextSibling.style.display = 'flex';
                                }}
                              />
                            ) : null}
                            <div
                              className="st-avatar-fallback"
                              style={{ display: evt.profile_picture ? 'none' : 'flex' }}
                            >
                              {evt.user_name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase()}
                            </div>
                            <span className="st-employee-name">{evt.user_name}</span>
                          </div>
                        </td>
                        <td className="st-date-text">
                          {new Date(evt.event_date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })}
                        </td>
                        <td>
                          {(() => {
                            let Icon = null;
                            let textColor = '#64748b';
                            let bgColor = 'rgba(100, 116, 139, 0.16)';
                            let borderColor = 'rgba(100, 116, 139, 0.28)';

                            if (evt.event_type === 'WS' || evt.title === 'Work Shift') {
                              Icon = '💼';
                              textColor = '#10b981';
                              bgColor = 'rgba(16, 185, 129, 0.14)';
                              borderColor = 'rgba(16, 185, 129, 0.28)';
                            } else if (evt.event_type === 'VL') {
                              Icon = '🌴';
                              textColor = '#3b82f6';
                              bgColor = 'rgba(59, 130, 246, 0.14)';
                              borderColor = 'rgba(59, 130, 246, 0.28)';
                            } else if (evt.event_type === 'HL' || evt.event_type === 'Holiday') {
                              Icon = '🎉';
                              textColor = '#8b5cf6';
                              bgColor = 'rgba(139, 92, 246, 0.14)';
                              borderColor = 'rgba(139, 92, 246, 0.28)';
                            }

                            return (
                              <span
                                className="st-type-badge"
                                style={{
                                  background: bgColor,
                                  color: textColor,
                                  border: `1px solid ${borderColor}`,
                                }}
                              >
                                {Icon && <span style={{ fontSize: '13px', lineHeight: 1 }}>{Icon}</span>}
                                <span>{evt.event_type}</span>
                              </span>
                            );
                          })()}
                        </td>
                        <td>
                          <div className="st-title-text">{evt.title}</div>
                          {evt.description && <div className="st-desc-text">{evt.description}</div>}
                        </td>
                        <td>
                          {getStatusBadge(evt)}
                        </td>
                        <td>
                          <div className="st-actions-cell">
                            {evt.status !== 'cancelled' && evt.status !== 'canceled' && (
                              <button className="st-action-btn edit" onClick={() => handleEditClick(evt)} title="Edit schedule">
                                <Edit2 size={15} />
                              </button>
                            )}
                            <button className="st-action-btn delete" onClick={() => handleDelete(evt.id)} title="Delete schedule">
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="6" className="st-empty-cell">
                        <div className="st-empty-wrap">
                          <div className="st-empty-emblem">
                            <CalendarIcon size={24} />
                          </div>
                          <h3>No schedules found</h3>
                          <p>Try adjusting the month, employee, or search filter.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {filteredEvents.length > itemsPerPage && (
              <div className="st-pagination-bar">
                <div className="st-pagination-info">
                  Showing <strong>{indexOfFirstItem + 1}</strong> to <strong>{Math.min(indexOfLastItem, filteredEvents.length)}</strong> of <strong>{filteredEvents.length}</strong> entries
                </div>
                <div className="st-pagination-controls">
                  <button
                    className="st-page-nav-btn"
                    onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                    disabled={currentPage === 1}
                  >
                    Previous
                  </button>

                  <div className="st-page-numbers">
                    {[...Array(totalPages)].map((_, index) => {
                      const pageNum = index + 1;
                      if (
                        pageNum === 1 ||
                        pageNum === totalPages ||
                        (pageNum >= currentPage - 1 && pageNum <= currentPage + 1)
                      ) {
                        return (
                          <button
                            key={pageNum}
                            onClick={() => paginate(pageNum)}
                            className={`st-page-num-btn ${currentPage === pageNum ? 'active' : ''}`}
                          >
                            {pageNum}
                          </button>
                        );
                      } else if (
                        pageNum === currentPage - 2 ||
                        pageNum === currentPage + 2
                      ) {
                        return <span key={pageNum} className="st-page-ellipsis">...</span>;
                      }
                      return null;
                    })}
                  </div>

                  <button
                    className="st-page-nav-btn"
                    onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                    disabled={currentPage === totalPages}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* New / Edit Schedule Modal */}
      {isModalOpen && (
        <div className="st-modal-overlay">
          <div className="st-modal-card">
            <div className="st-modal-header">
              <div className="st-modal-title-group">
                <div className="st-modal-icon">
                  <CalendarIcon size={18} />
                </div>
                <div>
                  <h2>{editingEventId ? 'Edit Schedule' : 'Assign New Schedule'}</h2>
                  <p>
                    {editingEventId
                      ? 'Modify schedule details or cancel this entry.'
                      : 'Assign a work shift or leave date to an employee.'}
                  </p>
                </div>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="st-modal-close" aria-label="Close modal">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCreateSchedule} className="st-modal-form">
              <div className="st-modal-grid">
                <div className="st-modal-field">
                  <label>Employee</label>
                  <select
                    className="input-field"
                    required
                    value={formData.user_id}
                    onChange={(e) => setFormData({ ...formData, user_id: e.target.value })}
                  >
                    <option value="">Select Employee</option>
                    {allEmployees.map(emp => (
                      <option key={emp.id} value={emp.id}>{emp.full_name}</option>
                    ))}
                  </select>
                </div>

                <div className="st-modal-field">
                  <label>Date</label>
                  <input
                    type="date"
                    className="input-field"
                    required
                    min={getTodayDate()}
                    value={formData.event_date}
                    onChange={handleDateChange}
                  />
                </div>

                <div className="st-modal-field">
                  <label>Type</label>
                  <select
                    className="input-field"
                    value={formData.event_type}
                    onChange={(e) => setFormData({ ...formData, event_type: e.target.value })}
                  >
                    <option value="WS">Work Shift (WS)</option>
                    <option value="VL">Leave (VL)</option>
                  </select>
                </div>

                <div className="st-modal-field">
                  <label>Title</label>
                  <input
                    type="text"
                    className="input-field"
                    required
                    placeholder="e.g., Regular Shift"
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  />
                </div>
              </div>

              <div className="st-modal-field">
                <label>Description (Optional)</label>
                <textarea
                  className="input-field"
                  rows="3"
                  placeholder="Any additional details..."
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                />
              </div>

              <div className="st-modal-footer">
                {editingEventId ? (
                  <button
                    type="button"
                    className="st-modal-cancel-danger"
                    onClick={() => handleCancelSchedule(editingEventId)}
                  >
                    Cancel Schedule
                  </button>
                ) : (
                  <button type="button" className="btn btn-ghost" onClick={() => setIsModalOpen(false)}>Close</button>
                )}
                <button type="submit" className="st-modal-submit">
                  {editingEventId ? 'Save Changes' : 'Assign Schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ScheduleTrackerPage;
