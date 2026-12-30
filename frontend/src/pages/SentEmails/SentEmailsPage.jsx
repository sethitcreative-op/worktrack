import React, { useState, useEffect, useCallback, useMemo } from 'react';
import axios from 'axios';
import {
  Folder,
  FolderOpen,
  Mail,
  Search,
  Paperclip,
  Download,
  Eye,
  Trash2,
  RefreshCw,
  HardDrive,
  FileCode,
  FileText,
  X,
  ChevronRight,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import API_BASE from '../../config/api';
import { useNotification } from '../../context/NotificationContext';
import './SentEmailsPage.css';

const MONTH_NAMES = {
  '01': 'January',
  '02': 'February',
  '03': 'March',
  '04': 'April',
  '05': 'May',
  '06': 'June',
  '07': 'July',
  '08': 'August',
  '09': 'September',
  '10': 'October',
  '11': 'November',
  '12': 'December',
};

const formatBytes = (bytes) => {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
};

const formatDateTime = (dateStr) => {
  if (!dateStr) return '—';
  const parsed = new Date(dateStr.replace(' ', 'T'));
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const SentEmailsPage = () => {
  const user = (() => { try { return JSON.parse(localStorage.getItem('user')) || {}; } catch { return {}; } })();
  const isAdmin = user?.role === 'admin';
  const { addNotification } = useNotification();

  const [emails, setEmails] = useState([]);
  const [folders, setFolders] = useState([]);
  const [senders, setSenders] = useState([]);
  const [storageInfo, setStorageInfo] = useState({
    directory: 'backend/uploads/sent_emails',
    total_emails: 0,
    total_attachments: 0,
    total_bytes: 0,
  });

  const [loading, setLoading] = useState(true);
  const [selectedFolder, setSelectedFolder] = useState('all');
  const [selectedSender, setSelectedSender] = useState('all');
  const [attachmentsOnly, setAttachmentsOnly] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorLoading, setInspectorLoading] = useState(false);
  const [selectedEmail, setSelectedEmail] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchSentEmails = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({ action: 'list' });
      if (selectedFolder !== 'all') params.append('folder', selectedFolder);
      if (selectedSender !== 'all') params.append('from_email', selectedSender);
      if (attachmentsOnly) params.append('has_attachment', '1');
      if (searchTerm.trim()) params.append('search', searchTerm.trim());

      const res = await axios.get(`${API_BASE}/sent_emails.php?${params.toString()}`);
      if (res.data.status === 'success') {
        setEmails(res.data.data || []);
        setFolders(res.data.folders || []);
        setSenders(res.data.senders || []);
        if (res.data.storage_info) {
          setStorageInfo(res.data.storage_info);
        }
      }
    } catch (err) {
      console.error('Failed to fetch sent emails:', err);
      addNotification({ type: 'error', message: 'Failed to load Sent Email Directory.' });
    } finally {
      setLoading(false);
    }
  }, [selectedFolder, selectedSender, attachmentsOnly, searchTerm, addNotification]);

  useEffect(() => {
    if (isAdmin) {
      fetchSentEmails();
    }
  }, [isAdmin, fetchSentEmails]);

  useEffect(() => {
    const onEmailSent = () => {
      if (isAdmin) {
        fetchSentEmails();
      }
    };
    window.addEventListener('sentEmailCreated', onEmailSent);
    return () => window.removeEventListener('sentEmailCreated', onEmailSent);
  }, [isAdmin, fetchSentEmails]);

  const folderTree = useMemo(() => {
    const byYear = {};
    folders.forEach((f) => {
      const [year = 'Other', month = ''] = (f.folder_path || '').split('/');
      if (!byYear[year]) byYear[year] = [];
      byYear[year].push({
        ...f,
        year,
        month,
        monthLabel: MONTH_NAMES[month] ? `${MONTH_NAMES[month]} (${month})` : f.folder_path,
      });
    });
    return Object.entries(byYear).sort((a, b) => b[0].localeCompare(a[0]));
  }, [folders]);

  const openInspector = async (emailItem) => {
    setInspectorOpen(true);
    setSelectedEmail(emailItem);
    setInspectorLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/sent_emails.php?action=detail&id=${emailItem.id}`);
      if (res.data.status === 'success' && res.data.data) {
        setSelectedEmail(res.data.data);
      }
    } catch (err) {
      console.error('Failed to load email detail:', err);
    } finally {
      setInspectorLoading(false);
    }
  };

  const getDownloadUrl = (id, type, inline = false) => {
    const base = `${API_BASE}/sent_emails.php?action=download&id=${id}&type=${type}`;
    return inline ? `${base}&inline=1` : base;
  };

  const triggerDownload = (e, id, type) => {
    e.stopPropagation();
    window.open(getDownloadUrl(id, type, false), '_blank', 'noopener,noreferrer');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await axios.delete(
        `${API_BASE}/sent_emails.php?id=${deleteTarget.id}&user_id=${user.id || 0}`
      );
      if (res.data.status === 'success') {
        addNotification({ type: 'success', message: 'Archived email and stored files removed.' });
        if (selectedEmail?.id === deleteTarget.id) {
          setInspectorOpen(false);
          setSelectedEmail(null);
        }
        setDeleteTarget(null);
        fetchSentEmails();
      } else {
        addNotification({ type: 'error', message: res.data.message || 'Delete failed.' });
      }
    } catch (err) {
      console.error('Delete sent email error:', err);
      addNotification({ type: 'error', message: 'Failed to delete archived email.' });
    } finally {
      setDeleting(false);
    }
  };

  const renderPreviewHtml = (html, emailObj = null) => {
    if (!html) return '<p style="font-family: sans-serif; padding: 20px;">No HTML body stored.</p>';
    const logoUrl = `${window.location.origin}/img/logo.jpg`;
    let rendered = html.replace(/cid:worktrack_logo/g, logoUrl);
    if (emailObj?.id && emailObj?.attachment_exists) {
      const attUrl = getDownloadUrl(emailObj.id, 'attachment', true);
      rendered = rendered.replace(/cid:announcement_image/g, attUrl);
    }
    return rendered;
  };

  if (!isAdmin) {
    return (
      <div className="page-container">
        <div className="dir-empty-state">
          <AlertTriangle size={36} />
          <h3>Administrator Access Required</h3>
          <p>Only administrators can access the Sent Email Directory.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="sent-emails-page page-container fade-in">
      <div className="sent-emails-header">
        <div>
          <h1 className="sent-emails-title">
            <FolderOpen size={26} />
            Sent Email Directory
          </h1>
          <p className="sent-emails-subtitle">
            File archive for outbound emails and attachments stored in{' '}
            <code>{storageInfo.directory}</code>
          </p>
        </div>

        <div className="sent-emails-stats">
          <div className="storage-pill">
            <Mail size={15} />
            <span>
              <strong>{storageInfo.total_emails}</strong> Emails
            </span>
          </div>
          <div className="storage-pill">
            <Paperclip size={15} />
            <span>
              <strong>{storageInfo.total_attachments}</strong> Attachments
            </span>
          </div>
          <div className="storage-pill">
            <HardDrive size={15} />
            <span>
              <strong>{formatBytes(storageInfo.total_bytes)}</strong> Used
            </span>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={fetchSentEmails}
            disabled={loading}
            title="Refresh directory"
          >
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="directory-explorer">
        {/* Left Directory Tree & Filters */}
        <aside className="directory-sidebar" aria-label="Email Folders">
          <div>
            <div className="dir-section-title">Folders (YYYY / MM)</div>
            <div className="dir-tree-list">
              <button
                type="button"
                className={`dir-tree-item ${selectedFolder === 'all' ? 'active' : ''}`}
                onClick={() => setSelectedFolder('all')}
              >
                <span className="dir-tree-item-left">
                  {selectedFolder === 'all' ? <FolderOpen size={16} /> : <Folder size={16} />}
                  <span>All Sent Emails</span>
                </span>
                <span className="dir-count-badge">{storageInfo.total_emails}</span>
              </button>

              {folderTree.map(([year, monthFolders]) => (
                <div key={year} className="dir-year-group">
                  <div className="dir-year-label">
                    <Folder size={14} />
                    <span>{year}</span>
                  </div>
                  {monthFolders.map((folder) => (
                    <button
                      key={folder.folder_path}
                      type="button"
                      className={`dir-tree-item is-nested ${
                        selectedFolder === folder.folder_path ? 'active' : ''
                      }`}
                      onClick={() => setSelectedFolder(folder.folder_path)}
                      title={`${folder.folder_path} (${formatBytes(folder.total_size)})`}
                    >
                      <span className="dir-tree-item-left">
                        {selectedFolder === folder.folder_path ? (
                          <FolderOpen size={15} />
                        ) : (
                          <Folder size={15} />
                        )}
                        <span>{folder.monthLabel}</span>
                      </span>
                      <span className="dir-count-badge">{folder.file_count}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="dir-filter-divider" />

          <div>
            <div className="dir-section-title">Sender Accounts</div>
            <div className="dir-tree-list">
              <button
                type="button"
                className={`dir-tree-item ${selectedSender === 'all' ? 'active' : ''}`}
                onClick={() => setSelectedSender('all')}
              >
                <span className="dir-tree-item-left">
                  <Mail size={15} />
                  <span>All Accounts</span>
                </span>
              </button>
              {senders.map((sender) => (
                <button
                  key={sender}
                  type="button"
                  className={`dir-tree-item ${selectedSender === sender ? 'active' : ''}`}
                  onClick={() => setSelectedSender(sender)}
                  title={sender}
                >
                  <span className="dir-tree-item-left">
                    <Mail size={14} />
                    <span>{sender}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="dir-filter-divider" />

          <label className="dir-checkbox-row">
            <input
              type="checkbox"
              checked={attachmentsOnly}
              onChange={(e) => setAttachmentsOnly(e.target.checked)}
            />
            <span>With Attachments Only</span>
          </label>
        </aside>

        {/* Right File Directory Listing */}
        <section className="directory-main">
          <div className="directory-toolbar">
            <div className="directory-breadcrumb">
              <span>uploads</span>
              <ChevronRight size={13} />
              <span>sent_emails</span>
              {selectedFolder !== 'all' ? (
                selectedFolder.split('/').map((seg, idx) => (
                  <React.Fragment key={`${seg}-${idx}`}>
                    <ChevronRight size={13} />
                    <span className="crumb-active">{seg}</span>
                  </React.Fragment>
                ))
              ) : (
                <>
                  <ChevronRight size={13} />
                  <span className="crumb-active">all</span>
                </>
              )}
            </div>

            <div className="directory-actions">
              <div className="dir-search-wrap">
                <Search size={15} className="dir-search-icon" />
                <input
                  type="text"
                  className="dir-search-input"
                  placeholder="Search recipient, subject, attachment..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="dir-table-wrap">
            {loading ? (
              <div className="dir-empty-state">
                <RefreshCw size={26} className="spin" />
                <p>Loading sent email directory...</p>
              </div>
            ) : emails.length === 0 ? (
              <div className="dir-empty-state">
                <FolderOpen size={42} style={{ opacity: 0.45 }} />
                <p>No archived emails found in this directory.</p>
              </div>
            ) : (
              <table className="sent-emails-table">
                <thead>
                  <tr>
                    <th>Email File / Subject</th>
                    <th>From</th>
                    <th>Recipient</th>
                    <th>Attachment</th>
                    <th>Size</th>
                    <th>Sent At</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {emails.map((item) => {
                    const totalSize = (Number(item.file_size) || 0) + (Number(item.attachment_size) || 0);
                    return (
                      <tr key={item.id} onClick={() => openInspector(item)}>
                        <td>
                          <div className="email-subject-cell">
                            <span className="email-subject-title" title={item.subject}>
                              {item.subject}
                            </span>
                            {item.message_text && (
                              <span className="email-snippet">{item.message_text}</span>
                            )}
                            <span className="email-file-tag">
                              {item.pdf_file_path ? <FileText size={12} /> : <FileCode size={12} />}
                              {item.pdf_file_path || item.eml_file_path || item.html_file_path || `record_${item.id}`}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="sender-badge" title={item.from_email}>
                            {item.from_email}
                          </span>
                        </td>
                        <td className="recipient-cell" title={item.recipient}>
                          {item.recipient}
                        </td>
                        <td>
                          {item.attachment_name ? (
                            <button
                              type="button"
                              className="attachment-chip"
                              title={`Download ${item.attachment_name} (${formatBytes(item.attachment_size)})`}
                              onClick={(e) => triggerDownload(e, item.id, 'attachment')}
                            >
                              <Paperclip size={12} />
                              <span>{item.attachment_name}</span>
                            </button>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>
                        <td className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {formatBytes(totalSize)}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>
                          {formatDateTime(item.created_at)}
                        </td>
                        <td>
                          <div className="row-actions-group">
                            <button
                              type="button"
                              className="dir-icon-btn"
                              title="Inspect Email File"
                              onClick={(e) => {
                                e.stopPropagation();
                                openInspector(item);
                              }}
                            >
                              <Eye size={15} />
                            </button>
                            {item.pdf_exists ? (
                              <button
                                type="button"
                                className="dir-icon-btn"
                                title="Download .pdf Archive"
                                onClick={(e) => triggerDownload(e, item.id, 'pdf')}
                              >
                                <Download size={15} />
                              </button>
                            ) : (
                              item.eml_exists && (
                                <button
                                  type="button"
                                  className="dir-icon-btn"
                                  title="Download .eml Archive"
                                  onClick={(e) => triggerDownload(e, item.id, 'eml')}
                                >
                                  <Download size={15} />
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              className="dir-icon-btn danger"
                              title="Delete Email & Stored Files"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(item);
                              }}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      {/* Email Inspector Modal */}
      {inspectorOpen && selectedEmail && (
        <div
          className="email-inspector-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectorOpen(false);
          }}
        >
          <div className="email-inspector-modal" role="dialog" aria-modal="true">
            <div className="inspector-header">
              <div>
                <h2 className="inspector-subject">{selectedEmail.subject}</h2>
                <div className="inspector-submeta">
                  Sent {formatDateTime(selectedEmail.created_at)}
                  {selectedEmail.sender_name ? ` by ${selectedEmail.sender_name}` : ''}
                </div>
              </div>
              <button
                type="button"
                className="dir-icon-btn"
                onClick={() => setInspectorOpen(false)}
                aria-label="Close preview"
              >
                <X size={16} />
              </button>
            </div>

            <div className="inspector-body">
              <div className="inspector-meta-grid">
                <div className="inspector-meta-item">
                  <span className="inspector-meta-label">From</span>
                  <span className="inspector-meta-value">{selectedEmail.from_email}</span>
                </div>
                <div className="inspector-meta-item">
                  <span className="inspector-meta-label">To</span>
                  <span className="inspector-meta-value">{selectedEmail.recipient}</span>
                </div>
                <div className="inspector-meta-item">
                  <span className="inspector-meta-label">Directory Path</span>
                  <span className="inspector-meta-value">
                    <code>backend/uploads/sent_emails/{selectedEmail.folder_path}/</code>
                  </span>
                </div>
                <div className="inspector-meta-item">
                  <span className="inspector-meta-label">Stored Files Size</span>
                  <span className="inspector-meta-value">
                    {formatBytes(
                      (Number(selectedEmail.file_size) || 0) +
                        (Number(selectedEmail.attachment_size) || 0)
                    )}
                  </span>
                </div>
              </div>

              <div className="inspector-files-strip">
                {selectedEmail.pdf_exists && (
                  <>
                    <a
                      href={getDownloadUrl(selectedEmail.id, 'pdf', true)}
                      className="btn btn-primary"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink size={15} />
                      <span>Open .PDF</span>
                    </a>
                    <a
                      href={getDownloadUrl(selectedEmail.id, 'pdf', false)}
                      className="btn btn-ghost"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Download size={15} />
                      <span>Download .PDF ({formatBytes(selectedEmail.file_size)})</span>
                    </a>
                  </>
                )}
                {selectedEmail.eml_exists && (
                  <a
                    href={getDownloadUrl(selectedEmail.id, 'eml', false)}
                    className="btn btn-ghost"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <FileCode size={15} />
                    <span>Download .EML ({formatBytes(selectedEmail.file_size)})</span>
                  </a>
                )}
                {selectedEmail.html_exists && (
                  <a
                    href={getDownloadUrl(selectedEmail.id, 'html', false)}
                    className="btn btn-ghost"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <FileText size={15} />
                    <span>Download .HTML</span>
                  </a>
                )}
                {selectedEmail.attachment_name && selectedEmail.attachment_exists && (
                  <>
                    <a
                      href={getDownloadUrl(selectedEmail.id, 'attachment', true)}
                      className="btn btn-primary"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink size={15} />
                      <span>Preview {selectedEmail.attachment_name}</span>
                    </a>
                    <a
                      href={getDownloadUrl(selectedEmail.id, 'attachment', false)}
                      className="btn btn-ghost"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Download size={15} />
                      <span>Download ({formatBytes(selectedEmail.attachment_size)})</span>
                    </a>
                  </>
                )}
              </div>

              <div className="inspector-preview-frame-wrap">
                {inspectorLoading ? (
                  <div className="dir-empty-state" style={{ background: 'var(--card-bg)' }}>
                    <RefreshCw size={22} className="spin" />
                    <p>Loading stored email body...</p>
                  </div>
                ) : selectedEmail.pdf_exists ? (
                  <iframe
                    title="Stored Email PDF Preview"
                    className="inspector-preview-frame"
                    src={getDownloadUrl(selectedEmail.id, 'pdf', true)}
                  />
                ) : (
                  <iframe
                    title="Stored Email Preview"
                    className="inspector-preview-frame"
                    sandbox=""
                    srcDoc={renderPreviewHtml(selectedEmail.message_html, selectedEmail)}
                  />
                )}
              </div>
            </div>

            <div className="inspector-footer">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setDeleteTarget(selectedEmail)}
              >
                <Trash2 size={15} />
                <span>Delete Files</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setInspectorOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="email-inspector-overlay"
          style={{ zIndex: 2400 }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setDeleteTarget(null);
          }}
        >
          <div className="email-inspector-modal" style={{ maxWidth: '420px' }} role="dialog" aria-modal="true">
            <div className="inspector-header">
              <div>
                <h2 className="inspector-subject">Delete Archived Email?</h2>
                <div className="inspector-submeta">
                  This permanently deletes the stored email files and attachment from the directory.
                </div>
              </div>
              <button
                type="button"
                className="dir-icon-btn"
                onClick={() => !deleting && setDeleteTarget(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="inspector-body" style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              <div>
                <strong>Subject:</strong> {deleteTarget.subject}
              </div>
              <div>
                <strong>Recipient:</strong> {deleteTarget.recipient}
              </div>
            </div>
            <div className="inspector-footer">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={deleting}
                onClick={handleConfirmDelete}
              >
                <Trash2 size={15} />
                <span>{deleting ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SentEmailsPage;
