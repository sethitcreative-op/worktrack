import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { RefreshCcw, Trash2, Search, Archive, Calendar, Briefcase } from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import './CalendarPage.css';
import './RecycleBinPage.css';
import API_BASE from '../../config/api';

const RecycleBinPage = () => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const user = (() => { try { return JSON.parse(localStorage.getItem('user')); } catch { return null; } })();
  const { addNotification } = useNotification();

  const fetchRecycleBin = async () => {
    setLoading(true);
    try {
      const [schedulesRes, leavesRes] = await Promise.all([
        axios.get(`${API_BASE}/calendar.php?role=admin&user_id=${user.id}&source=recycle`),
        axios.get(`${API_BASE}/leaves.php?action=requests&role=admin&source=recycle`)
      ]);

      const schedules = (schedulesRes.data.data || []).map(s => ({
        ...s,
        dataType: 'schedule',
        displayType: 'Schedule',
        dateStr: s.event_date
      }));

      const leaves = (leavesRes.data.data || []).map(l => ({
        ...l,
        dataType: 'leave',
        displayType: 'Leave Request',
        title: l.leave_type,
        dateStr: `${l.start_date} to ${l.end_date}`
      }));

      const allItems = [...schedules, ...leaves].sort((a, b) => new Date(b.created_at || b.updated_at || b.dateStr) - new Date(a.created_at || a.updated_at || a.dateStr));
      setItems(allItems);
    } catch (err) {
      console.error(err);
      addNotification({ type: 'error', message: 'Failed to fetch recycle bin items.' });
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchRecycleBin();
  }, []);

  const handleRestore = async (item) => {
    if (!window.confirm('Are you sure you want to restore this item?')) return;
    try {
      const endpoint = item.dataType === 'schedule' ? `${API_BASE}/calendar.php?id=${item.id}&action=restore&is_admin=true&user_id=${user.id}` : `${API_BASE}/leaves.php?id=${item.id}&action=restore&admin_id=${user.id}`;
      const res = await axios.delete(endpoint);
      if (res.data.status === 'success') {
        addNotification({ type: 'success', message: 'Item restored successfully.' });
        fetchRecycleBin();
      } else {
        addNotification({ type: 'error', message: res.data.message || 'Failed to restore item.' });
      }
    } catch (err) {
      addNotification({ type: 'error', message: 'Failed to restore item.' });
    }
  };

  const handlePermanentDelete = async (item) => {
    if (!window.confirm('Are you sure you want to permanently delete this item? This action cannot be undone.')) return;
    try {
      const endpoint = item.dataType === 'schedule' ? `${API_BASE}/calendar.php?id=${item.id}&action=permanent_delete&is_admin=true&user_id=${user.id}` : `${API_BASE}/leaves.php?id=${item.id}&action=permanent_delete&admin_id=${user.id}`;
      const res = await axios.delete(endpoint);
      if (res.data.status === 'success') {
        addNotification({ type: 'success', message: 'Item permanently deleted.' });
        fetchRecycleBin();
      } else {
        addNotification({ type: 'error', message: res.data.message || 'Failed to permanently delete item.' });
      }
    } catch (err) {
      addNotification({ type: 'error', message: 'Failed to permanently delete item.' });
    }
  };

  const filteredItems = items.filter(item => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    return (
      (item.user_name || '').toLowerCase().includes(term) ||
      (item.title || '').toLowerCase().includes(term) ||
      (item.displayType || '').toLowerCase().includes(term)
    );
  });

  return (
    <div className="recycle-bin-page">
      <header className="rb-toolbar">
        <div className="rb-toolbar-left">
          <div className="rb-hero-icon">
            <Trash2 size={24} />
          </div>
          <div className="rb-title-group">
            <div className="rb-eyebrow-row">
              <span className="rb-eyebrow-pill">
                <Archive size={12} />
                <span>Archive &amp; Recovery</span>
              </span>
              <span className="rb-item-count">
                {filteredItems.length} {filteredItems.length === 1 ? 'item' : 'items'}
              </span>
            </div>
            <h1 className="rb-page-title">Recycle Bin</h1>
            <p className="rb-page-subtitle">Restore or permanently delete removed schedules and leaves.</p>
          </div>
        </div>

        <div className="rb-toolbar-right">
          <div className="rb-search-box">
            <Search className="rb-search-icon" size={16} />
            <input
              type="text"
              placeholder="Search deleted items..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      </header>

      <div className="rb-table-card">
        <div className="rb-table-responsive">
          <table className="rb-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Employee</th>
                <th>Date(s)</th>
                <th>Title / Description</th>
                <th>Previous Status</th>
                <th className="is-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="6" className="rb-loading-cell">
                    <div className="loading-spinner"></div>
                  </td>
                </tr>
              ) : filteredItems.length > 0 ? (
                filteredItems.map(item => {
                  const prevStatus = (item.previous_status || 'Unknown').toLowerCase();
                  return (
                    <tr key={`${item.dataType}-${item.id}`}>
                      <td>
                        <span className={`rb-type-badge ${item.dataType === 'leave' ? 'is-leave' : 'is-schedule'}`}>
                          {item.dataType === 'leave' ? <Briefcase size={12} /> : <Calendar size={12} />}
                          <span>{item.displayType}</span>
                        </span>
                      </td>
                      <td>
                        <div className="rb-employee-cell">
                          {item.profile_picture ? (
                            <img
                              src={item.profile_picture.startsWith('http') || item.profile_picture.startsWith('data:') ? item.profile_picture : `${API_BASE.replace('/api', '')}/${item.profile_picture}`}
                              alt=""
                              className="rb-avatar-img"
                            />
                          ) : (
                            <div className="rb-avatar-fallback">
                              {item.user_name ? item.user_name.charAt(0).toUpperCase() : 'U'}
                            </div>
                          )}
                          <span className="rb-employee-name">{item.user_name}</span>
                        </div>
                      </td>
                      <td className="rb-date-text">{item.dateStr}</td>
                      <td>
                        <div className="rb-title-text">{item.title}</div>
                        {item.description && <div className="rb-desc-text">{item.description}</div>}
                      </td>
                      <td>
                        <span className={`rb-status-pill is-${prevStatus}`}>
                          <span className="rb-status-dot" />
                          <span>{item.previous_status || 'Unknown'}</span>
                        </span>
                      </td>
                      <td>
                        <div className="rb-actions-cell">
                          <button
                            className="rb-action-btn restore"
                            onClick={() => handleRestore(item)}
                            title="Restore"
                          >
                            <RefreshCcw size={15} />
                          </button>
                          <button
                            className="rb-action-btn delete"
                            onClick={() => handlePermanentDelete(item)}
                            title="Delete Permanently"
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
                  <td colSpan="6" className="rb-empty-cell">
                    <div className="rb-empty-wrap">
                      <div className="rb-empty-emblem">
                        <Trash2 size={26} />
                      </div>
                      <h3>Recycle bin is empty</h3>
                      <p>Deleted schedules and leave requests will appear here.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default RecycleBinPage;
