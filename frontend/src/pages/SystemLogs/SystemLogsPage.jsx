import React, { useState, useEffect } from 'react';
import { FileText, Search, Filter, ChevronDown } from 'lucide-react';
import './SystemLogsPage.css';
import API_BASE from '../../config/api';

const formatIpAddress = (ip) => {
  if (!ip) return 'N/A';
  if (ip === '::1' || ip === '127.0.0.1') {
    return `Localhost (${ip})`;
  }
  return ip;
};

const formatDeviceLabel = (userAgent) => {
  if (!userAgent) return 'N/A';
  const ua = userAgent.toLowerCase();

  let browser = 'Browser';
  if (ua.includes('edg/')) browser = 'Edge';
  else if (ua.includes('opr/') || ua.includes('opera')) browser = 'Opera';
  else if (ua.includes('chrome/')) browser = 'Chrome';
  else if (ua.includes('firefox/')) browser = 'Firefox';
  else if (ua.includes('safari/') && !ua.includes('chrome/')) browser = 'Safari';
  else if (ua.includes('curl/')) browser = 'cURL';
  else if (ua.includes('postman')) browser = 'Postman';

  let os = '';
  if (ua.includes('windows')) os = 'Windows';
  else if (ua.includes('android')) os = 'Android';
  else if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ios')) os = 'iOS';
  else if (ua.includes('mac os x') || ua.includes('macintosh')) os = 'macOS';
  else if (ua.includes('linux')) os = 'Linux';

  if (browser === 'Browser' && !os) {
    return userAgent;
  }
  return os ? `${browser} • ${os}` : browser;
};

const formatDescription = (description) => {
  if (!description) return '';
  return description
    .replace(/\s+\./g, '.')
    .replace(/\bpermanent_delete\b/g, 'permanent delete')
    .replace(/\bsoft_delete\b/g, 'soft delete')
    .replace(/\s{2,}/g, ' ')
    .trim();
};

const SystemLogsPage = () => {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');

  useEffect(() => {
    fetchLogs();
  }, []);

  const fetchLogs = async () => {
    try {
      setLoading(true);
      const url = `${API_BASE}/logs.php`;
      const response = await fetch(url);
      const data = await response.json();

      if (data.status === 'success') {
        setLogs(data.data);
      }
    } catch (error) {
      console.error('Error fetching logs:', error);
    } finally {
      setLoading(false);
    }
  };

  const getActionColor = (action = '') => {
    const upper = action.toUpperCase();
    if (upper.includes('LOGIN')) return 'bg-blue';
    if (upper.includes('DOWNLOAD')) return 'bg-cyan';
    if (upper.includes('DELETE') || upper.includes('CANCEL') || upper.includes('REJECT')) return 'bg-red';
    if (
      upper.includes('CREATE') ||
      upper.includes('ADD') ||
      upper.includes('APPROVE') ||
      upper.includes('ASSIGN') ||
      upper.includes('UPLOAD') ||
      upper.endsWith('_IN')
    ) {
      return 'bg-green';
    }
    if (
      upper.includes('UPDATE') ||
      upper.includes('EDIT') ||
      upper.includes('RESET') ||
      upper.includes('SAVE') ||
      upper.endsWith('_OUT')
    ) {
      return 'bg-orange';
    }
    if (upper.includes('SUBMIT') || upper.includes('SEND_EMAIL')) return 'bg-purple';
    return 'bg-gray';
  };

  const filteredLogs = logs.filter((log) => {
    const query = searchTerm.trim().toLowerCase();
    const formattedAction = (log.action || '').replace(/_/g, ' ').toLowerCase();
    const formattedDesc = formatDescription(log.description).toLowerCase();
    const deviceLabel = formatDeviceLabel(log.user_agent).toLowerCase();
    const ipLabel = formatIpAddress(log.ip_address).toLowerCase();

    const matchesSearch =
      !query ||
      (log.user_name || '').toLowerCase().includes(query) ||
      formattedDesc.includes(query) ||
      (log.action || '').toLowerCase().includes(query) ||
      formattedAction.includes(query) ||
      ipLabel.includes(query) ||
      deviceLabel.includes(query);

    const matchesAction = actionFilter === 'ALL' || log.action === actionFilter;

    return matchesSearch && matchesAction;
  });

  const uniqueActions = ['ALL', ...new Set(logs.map((log) => log.action))];

  return (
    <div className="system-logs-container page-container fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <FileText size={28} style={{ marginRight: '12px' }} /> System Logs
          </h1>
          <p className="page-subtitle">Audit trail of all system activities</p>
        </div>
      </div>

      <div className="logs-content glass-panel">
        <div className="logs-controls">
          <div className="logs-controls-left">
            <div className="search-box">
              <Search size={18} className="search-icon" />
              <input
                type="text"
                placeholder="Search user, action or description..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="search-input"
              />
            </div>

            <div className="filter-box">
              <Filter size={18} className="filter-icon" />
              <select
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                className="filter-select"
              >
                {uniqueActions.map((action) => (
                  <option key={action} value={action}>
                    {action === 'ALL' ? 'All Actions' : action.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="filter-chevron" />
            </div>
          </div>

          {!loading && (
            <span className="logs-count">
              Showing {filteredLogs.length} of {logs.length} logs
            </span>
          )}
        </div>

        <div className="logs-table-container custom-scrollbar">
          {loading ? (
            <div className="loading-state">Loading logs...</div>
          ) : filteredLogs.length > 0 ? (
            <table className="logs-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>User</th>
                  <th>Action</th>
                  <th>Description</th>
                  <th>Device Logs</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((log) => {
                  const userName = (log.user_name || '').trim() || 'System / Unknown';
                  const cleanDescription = formatDescription(log.description);
                  const deviceLabel = formatDeviceLabel(log.user_agent);
                  const ipLabel = formatIpAddress(log.ip_address);

                  return (
                    <tr key={log.id} className="log-row">
                      <td data-label="Timestamp" className="log-time-cell time-cell">
                        {new Date(log.created_at).toLocaleString(undefined, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td data-label="User" className="log-user-cell user-cell" title={userName}>
                        {userName}
                      </td>
                      <td data-label="Action" className="log-action-cell action-cell">
                        <span className={`action-badge ${getActionColor(log.action)}`}>
                          {log.action.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td data-label="Description" className="log-desc-cell desc-cell">
                        {cleanDescription}
                      </td>
                      <td data-label="Device Logs" className="log-device-cell device-cell">
                        <div className="device-info">
                          <div className="device-ip" title={log.ip_address || 'N/A'}>
                            <span className="device-label">IP:</span> {ipLabel}
                          </div>
                          <div className="device-agent" title={log.user_agent || 'N/A'}>
                            <span className="device-label">Device:</span> {deviceLabel}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="empty-state">
              <FileText size={48} className="empty-icon" />
              <p>No logs found matching your criteria</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default SystemLogsPage;
