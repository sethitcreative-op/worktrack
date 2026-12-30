import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Mail,
  Megaphone,
  X,
  Send,
  Paperclip,
  Type,
  Bold,
  Italic,
  Underline,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  FolderOpen,
  ChevronDown,
  ChevronUp,
  Users,
  UserCheck,
  Search
} from 'lucide-react';
import axios from 'axios';
import './FloatingEmail.css';
import API_BASE from '../config/api';

const ANNOUNCEMENT_PRESETS = [
  'Specific',
  'Delayed Pay',
  'Payroll Update',
  'Schedule Change',
  'Holiday Notice',
  'Policy Update',
  'Urgent Notice'
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const FloatingEmail = () => {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showFormatting, setShowFormatting] = useState(false);
  const [composeMode, setComposeMode] = useState('normal'); // 'normal' | 'announcement'

  const fileInputRef = useRef(null);
  const editorRef = useRef(null);
  const recipientGroupRef = useRef(null);
  const recipientDismissedRef = useRef(false);

  const user = (() => {
    try { return JSON.parse(localStorage.getItem('user')) || {}; } catch { return {}; }
  })();
  const defaultEmail = user.email || '';

  const [formData, setFormData] = useState({
    from_email: defaultEmail,
    recipient: '',
    subject: ''
  });
  const [announcementPreset, setAnnouncementPreset] = useState('Specific');
  const [customAnnouncementType, setCustomAnnouncementType] = useState('');
  const [sendScope, setSendScope] = useState('all'); // 'all' | 'specific'
  const [selectedSpecificIds, setSelectedSpecificIds] = useState([]);
  const [specificSearch, setSpecificSearch] = useState('');
  const [showAllPreview, setShowAllPreview] = useState(false);

  const [attachment, setAttachment] = useState(null);
  const [senderEmails, setSenderEmails] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [showRecipientDropdown, setShowRecipientDropdown] = useState(false);
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusModal, setStatusModal] = useState({
    isOpen: false,
    type: 'success',
    title: '',
    message: ''
  });

  const openStatusModal = (type, title, message) => {
    setStatusModal({ isOpen: true, type, title, message });
  };

  const closeStatusModal = () => {
    setStatusModal(prev => ({ ...prev, isOpen: false }));
  };

  useEffect(() => {
    const fetchEmployees = async () => {
      try {
        const res = await axios.get(`${API_BASE}/employees.php?action=list`);
        if (res.data.status === 'success') {
          setEmployees(res.data.data || []);
        }
      } catch (err) {
        console.error("Error fetching employees:", err);
      }
    };
    if (user?.role === 'admin') {
      fetchEmployees();
    }
  }, [user?.role]);

  useEffect(() => {
    const fetchSenders = async () => {
      try {
        const response = await axios.get(`${API_BASE}/mailer.php`);
        if (response.data.status === 'success' && response.data.emails) {
          setSenderEmails(response.data.emails);
          if (response.data.emails.length > 0) {
            if (response.data.emails.includes(defaultEmail)) {
              setFormData(prev => ({ ...prev, from_email: defaultEmail }));
            } else {
              setFormData(prev => ({ ...prev, from_email: response.data.emails[0] }));
            }
          }
        }
      } catch (error) {
        console.error("Error fetching sender emails:", error);
      }
    };
    fetchSenders();
  }, [defaultEmail]);

  useEffect(() => {
    if (!showRecipientDropdown) return;
    const handleClickOutside = (e) => {
      if (recipientGroupRef.current && !recipientGroupRef.current.contains(e.target)) {
        recipientDismissedRef.current = false;
        setShowRecipientDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showRecipientDropdown]);

  const activeEmployees = useMemo(
    () => employees.filter(emp => String(emp.is_active ?? 1) === '1'),
    [employees]
  );

  const registeredEmployees = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const emp of activeEmployees) {
      const email = (emp.email || '').trim();
      if (!email || !EMAIL_REGEX.test(email)) continue;
      const lower = email.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        list.push({ ...emp, cleanEmail: email });
      }
    }
    return list;
  }, [activeEmployees]);

  const unregisteredEmployees = useMemo(
    () => activeEmployees.filter(emp => {
      const email = (emp.email || '').trim();
      return !email || !EMAIL_REGEX.test(email);
    }),
    [activeEmployees]
  );

  const selectedEmployeeObjects = useMemo(
    () => registeredEmployees.filter(emp => selectedSpecificIds.includes(emp.id)),
    [registeredEmployees, selectedSpecificIds]
  );

  const filteredSpecificEmployees = useMemo(() => {
    const q = specificSearch.trim().toLowerCase();
    return activeEmployees.filter(emp => {
      if (!q) return true;
      return (
        (emp.full_name || '').toLowerCase().includes(q) ||
        (emp.email || '').toLowerCase().includes(q) ||
        (emp.username || '').toLowerCase().includes(q)
      );
    });
  }, [activeEmployees, specificSearch]);

  const toggleOpen = () => {
    setIsOpen(!isOpen);
  };

  const closeWindow = (e) => {
    e.stopPropagation();
    recipientDismissedRef.current = false;
    setShowRecipientDropdown(false);
    setIsOpen(false);
  };

  const handleModeSwitch = (nextMode) => {
    setComposeMode(nextMode);
    recipientDismissedRef.current = false;
    setShowRecipientDropdown(false);
  };

  const handleInputChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    if (e.target.name === 'recipient' && !recipientDismissedRef.current) {
      setShowRecipientDropdown(true);
    }
  };

  const minimizeRecipientDropdown = () => {
    recipientDismissedRef.current = true;
    setShowRecipientDropdown(false);
  };

  const toggleRecipientDropdown = () => {
    if (showRecipientDropdown) {
      minimizeRecipientDropdown();
    } else {
      recipientDismissedRef.current = false;
      setShowRecipientDropdown(true);
    }
  };

  const handleRecipientBlur = (e) => {
    if (!recipientGroupRef.current?.contains(e.relatedTarget)) {
      recipientDismissedRef.current = false;
      setShowRecipientDropdown(false);
    }
  };

  const handleRecipientKeyDown = (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      if (showRecipientDropdown) {
        e.preventDefault();
        minimizeRecipientDropdown();
      }
    }
  };

  const selectRecipient = (email) => {
    setFormData(prev => {
      const raw = prev.recipient || '';
      if (!raw.includes(',')) {
        return { ...prev, recipient: email };
      }
      const parts = raw.split(',');
      parts.pop();
      const existing = parts.map(p => p.trim()).filter(Boolean);
      if (!existing.some(e => e.toLowerCase() === email.toLowerCase())) {
        existing.push(email);
      }
      return { ...prev, recipient: existing.join(', ') };
    });
    recipientDismissedRef.current = false;
    setShowRecipientDropdown(false);
    setRoleFilter('all');
  };

  const toggleSpecificEmployee = (emp) => {
    const email = (emp.email || '').trim();
    if (!email || !EMAIL_REGEX.test(email)) return;
    setSelectedSpecificIds(prev =>
      prev.includes(emp.id) ? prev.filter(id => id !== emp.id) : [...prev, emp.id]
    );
  };

  const handleRoleFilter = (type) => {
    setRoleFilter(type);
  };

  const emailTemplates = {
    '': 'Select Template...',
    'welcome': { subject: 'Welcome to the Team!', body: 'Hi Team,<br><br>Please join me in welcoming our newest member to the company!<br><br>Best,' },
    'policy': { subject: 'Important: Company Policy Update', body: 'Dear Team,<br><br>Please be advised of the recent updates to our company policy.<br><br>Thank you,' },
    'meeting': { subject: 'Mandatory Team Meeting', body: 'Hi Everyone,<br><br>This is a reminder for our upcoming mandatory team meeting.<br><br>See you there,' }
  };

  const handleTemplateChange = (e) => {
    const t = emailTemplates[e.target.value];
    if (t && typeof t === 'object') {
      setFormData(prev => ({ ...prev, subject: t.subject }));
      if (editorRef.current) {
        editorRef.current.innerHTML = t.body;
      }
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/gif'];
      if (!allowedTypes.includes(file.type)) {
        openStatusModal('warning', 'Invalid File Type', 'Only PDF and image files (PNG, JPG, GIF) are allowed.');
        return;
      }
      setAttachment(file);
    }
  };

  const formatText = (command) => {
    document.execCommand(command, false, null);
    if (editorRef.current) {
      editorRef.current.focus();
    }
  };

  const resetComposeForm = () => {
    const resetSender = senderEmails.length > 0 ? senderEmails[0] : defaultEmail;
    setFormData({ from_email: resetSender, recipient: '', subject: '' });
    setAnnouncementPreset('Specific');
    setCustomAnnouncementType('');
    setSendScope('all');
    setSelectedSpecificIds([]);
    setSpecificSearch('');
    setShowAllPreview(false);
    setAttachment(null);
    if (editorRef.current) editorRef.current.innerHTML = '';
  };

  const sendEmail = async () => {
    const message = editorRef.current ? editorRef.current.innerHTML : '';
    const plainText = editorRef.current ? editorRef.current.textContent.trim() : '';

    if (composeMode === 'announcement') {
      const resolvedType = announcementPreset === 'Specific'
        ? customAnnouncementType.trim()
        : announcementPreset;

      if (!resolvedType) {
        openStatusModal('warning', 'Announcement Type Required', 'Please specify the announcement type (e.g. Delayed Pay, Schedule Change).');
        return;
      }
      if (!formData.subject.trim() || !plainText) {
        openStatusModal('warning', 'Missing Information', 'Please enter both the subject and description for the announcement.');
        return;
      }
      if (sendScope === 'all' && registeredEmployees.length === 0) {
        openStatusModal('warning', 'No Registered Emails', 'No active employees have a registered email address.');
        return;
      }
      if (sendScope === 'specific' && selectedEmployeeObjects.length === 0) {
        openStatusModal('warning', 'No Employee Selected', 'Please select at least one employee with a registered email address.');
        return;
      }

      setLoading(true);
      const payload = new FormData();
      payload.append('mode', 'announcement');
      payload.append('announcement_type', resolvedType);
      payload.append('send_scope', sendScope);
      payload.append('from_email', formData.from_email);
      payload.append('recipient', sendScope === 'specific'
        ? selectedEmployeeObjects.map(emp => emp.cleanEmail).join(', ')
        : ''
      );
      payload.append('subject', formData.subject.trim());
      payload.append('message', message);
      if (user?.id) payload.append('user_id', user.id);
      if (attachment) payload.append('attachment', attachment);

      try {
        const response = await axios.post(`${API_BASE}/mailer.php`, payload, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });

        if (response.data.status === 'success') {
          recipientDismissedRef.current = false;
          setShowRecipientDropdown(false);
          setIsOpen(false);
          resetComposeForm();
          window.dispatchEvent(new Event('sentEmailCreated'));
          openStatusModal(
            'success',
            'Announcement Sent',
            response.data.message || 'Your announcement email was sent and archived.'
          );
        } else {
          openStatusModal('error', 'Failed to Send', response.data.message || 'Unable to send announcement email.');
        }
      } catch (error) {
        console.error(error);
        openStatusModal('error', 'Sending Error', 'An error occurred while sending the announcement email. Please try again.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!formData.recipient.trim() || !formData.subject.trim() || !plainText) {
      openStatusModal('warning', 'Missing Information', 'Please fill in the recipient, subject, and message before sending.');
      return;
    }

    setLoading(true);

    const payload = new FormData();
    payload.append('mode', 'normal');
    payload.append('from_email', formData.from_email);
    payload.append('recipient', formData.recipient);
    payload.append('subject', formData.subject);
    payload.append('message', message);
    if (user?.id) {
      payload.append('user_id', user.id);
    }
    if (attachment) {
      payload.append('attachment', attachment);
    }

    try {
      const response = await axios.post(`${API_BASE}/mailer.php`, payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      if (response.data.status === 'success') {
        const sentTo = formData.recipient;
        recipientDismissedRef.current = false;
        setShowRecipientDropdown(false);
        setIsOpen(false);
        resetComposeForm();
        window.dispatchEvent(new Event('sentEmailCreated'));
        openStatusModal('success', 'Email Sent', `Your email to ${sentTo} was sent and saved to the Sent Email Directory.`);
      } else {
        openStatusModal('error', 'Failed to Send', response.data.message || 'Unable to send the email.');
      }
    } catch (error) {
      console.error(error);
      openStatusModal('error', 'Sending Error', 'An error occurred while sending the email. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (user.role !== 'admin') {
    return null;
  }

  return (
    <div className="floating-email-container">
      {isOpen && (
        <div className={`email-compose-window ${composeMode === 'announcement' ? 'is-announcement-mode' : ''}`}>
          <div className="email-header">
            <div className="email-header-left">
              <span className="email-title">
                {composeMode === 'announcement' ? 'Email Announcement' : 'New Message'}
              </span>
              <div className="email-mode-toggle" role="tablist" aria-label="Compose Mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={composeMode === 'normal'}
                  className={`mode-toggle-btn ${composeMode === 'normal' ? 'active' : ''}`}
                  onClick={() => handleModeSwitch('normal')}
                >
                  <Mail size={12} />
                  <span>Normal</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={composeMode === 'announcement'}
                  className={`mode-toggle-btn announcement ${composeMode === 'announcement' ? 'active' : ''}`}
                  onClick={() => handleModeSwitch('announcement')}
                >
                  <Megaphone size={12} />
                  <span>Announcement</span>
                </button>
              </div>
            </div>
            <div className="email-actions">
              <button
                type="button"
                className="email-action-btn"
                title="Open Sent Email Directory"
                onClick={() => {
                  setIsOpen(false);
                  navigate('/sent-emails');
                }}
              >
                <FolderOpen size={16} />
              </button>
              <button type="button" className="email-action-btn" onClick={closeWindow}>
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="email-body">
            {/* From: Sender */}
            <div className="email-input-group email-labeled-row">
              <span className="email-row-label">From:</span>
              <select
                name="from_email"
                className="email-input"
                style={{ paddingLeft: '0' }}
                value={formData.from_email}
                onChange={handleInputChange}
              >
                {senderEmails.length > 0 ? (
                  senderEmails.map((email, idx) => (
                    <option key={idx} value={email}>{email}</option>
                  ))
                ) : (
                  <option value={defaultEmail}>{defaultEmail}</option>
                )}
              </select>
            </div>

            {composeMode === 'announcement' ? (
              <>
                {/* Announcement: Specific (ex. Delayed Pay, etc..) */}
                <div className="email-input-group email-labeled-row announcement-type-row">
                  <span className="email-row-label">Announcement:</span>
                  <div className="announcement-type-controls">
                    <select
                      className="announcement-preset-select"
                      value={announcementPreset}
                      onChange={(e) => setAnnouncementPreset(e.target.value)}
                    >
                      {ANNOUNCEMENT_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {preset === 'Specific' ? 'Specific (Custom)' : preset}
                        </option>
                      ))}
                    </select>
                    {announcementPreset === 'Specific' && (
                      <input
                        type="text"
                        className="announcement-custom-input"
                        placeholder="ex. Delayed Pay, System Notice..."
                        value={customAnnouncementType}
                        onChange={(e) => setCustomAnnouncementType(e.target.value)}
                      />
                    )}
                  </div>
                </div>

                {/* Subject */}
                <div className="email-input-group email-labeled-row">
                  <span className="email-row-label">Subject:</span>
                  <input
                    type="text"
                    name="subject"
                    placeholder="Announcement subject"
                    className="email-input"
                    style={{ paddingLeft: '0' }}
                    value={formData.subject}
                    onChange={handleInputChange}
                  />
                </div>

                {/* Send to: (All, Specific Employee) */}
                <div className="announcement-sendto-section">
                  <div className="announcement-sendto-header">
                    <span className="email-row-label">Send to:</span>
                    <div className="sendto-scope-pills">
                      <button
                        type="button"
                        className={`sendto-pill ${sendScope === 'all' ? 'active' : ''}`}
                        onClick={() => setSendScope('all')}
                      >
                        <Users size={13} />
                        <span>All Registered ({registeredEmployees.length})</span>
                      </button>
                      <button
                        type="button"
                        className={`sendto-pill ${sendScope === 'specific' ? 'active' : ''}`}
                        onClick={() => setSendScope('specific')}
                      >
                        <UserCheck size={13} />
                        <span>Specific Employee</span>
                      </button>
                    </div>
                  </div>

                  {sendScope === 'all' ? (
                    <div className="sendto-all-summary">
                      <div className="sendto-summary-row">
                        <span className="sendto-count-badge ok">
                          {registeredEmployees.length} registered will receive
                        </span>
                        {unregisteredEmployees.length > 0 && (
                          <span className="sendto-count-badge skipped">
                            {unregisteredEmployees.length} unregistered (skipped)
                          </span>
                        )}
                        <button
                          type="button"
                          className="sendto-preview-toggle"
                          onClick={() => setShowAllPreview(v => !v)}
                        >
                          {showAllPreview ? 'Hide list' : 'View list'}
                        </button>
                      </div>
                      {showAllPreview && (
                        <div className="sendto-preview-list">
                          {registeredEmployees.map(emp => (
                            <div key={emp.id} className="sendto-preview-item">
                              <span className="preview-emp-name">{emp.full_name}</span>
                              <span className="preview-emp-email">{emp.cleanEmail}</span>
                            </div>
                          ))}
                          {unregisteredEmployees.map(emp => (
                            <div key={emp.id} className="sendto-preview-item is-unregistered">
                              <span className="preview-emp-name">{emp.full_name}</span>
                              <span className="preview-emp-email">No email registered (cannot receive)</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="sendto-specific-panel">
                      {selectedEmployeeObjects.length > 0 && (
                        <div className="selected-emp-chips">
                          {selectedEmployeeObjects.map(emp => (
                            <span key={emp.id} className="selected-emp-chip">
                              {emp.full_name}
                              <button
                                type="button"
                                onClick={() => toggleSpecificEmployee(emp)}
                                aria-label={`Remove ${emp.full_name}`}
                              >
                                <X size={11} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="specific-search-box">
                        <Search size={13} className="specific-search-icon" />
                        <input
                          type="text"
                          placeholder="Search registered employee..."
                          value={specificSearch}
                          onChange={(e) => setSpecificSearch(e.target.value)}
                        />
                      </div>
                      <div className="specific-emp-list">
                        {filteredSpecificEmployees.length === 0 ? (
                          <div className="recipient-empty">No matching employees</div>
                        ) : (
                          filteredSpecificEmployees.map(emp => {
                            const cleanEmail = (emp.email || '').trim();
                            const isRegistered = Boolean(cleanEmail && EMAIL_REGEX.test(cleanEmail));
                            const isSelected = selectedSpecificIds.includes(emp.id);
                            return (
                              <button
                                type="button"
                                key={emp.id}
                                disabled={!isRegistered}
                                className={`specific-emp-item ${isSelected ? 'selected' : ''} ${!isRegistered ? 'disabled' : ''}`}
                                onClick={() => toggleSpecificEmployee(emp)}
                              >
                                <div className="specific-emp-info">
                                  <span className="recipient-name">{emp.full_name}</span>
                                  <span className="recipient-email">
                                    {isRegistered ? cleanEmail : 'No email registered'}
                                  </span>
                                </div>
                                <span className={`specific-emp-status ${isRegistered ? (isSelected ? 'checked' : 'ready') : 'unregistered'}`}>
                                  {!isRegistered ? 'Unregistered' : (isSelected ? 'Selected' : 'Select')}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <div
                  className="email-input-group recipient-group"
                  ref={recipientGroupRef}
                  onBlur={handleRecipientBlur}
                  style={{ position: 'relative' }}
                >
                  <input
                    type="text"
                    name="recipient"
                    placeholder="To (Search name or email, use commas for multiple)"
                    className="email-input recipient-input"
                    value={formData.recipient}
                    onChange={handleInputChange}
                    onFocus={() => {
                      recipientDismissedRef.current = false;
                      setShowRecipientDropdown(true);
                    }}
                    onKeyDown={handleRecipientKeyDown}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="recipient-toggle-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={toggleRecipientDropdown}
                    title={showRecipientDropdown ? 'Minimize recipient list' : 'Show recipient list'}
                    aria-label={showRecipientDropdown ? 'Minimize recipient list' : 'Show recipient list'}
                    aria-expanded={showRecipientDropdown}
                  >
                    {showRecipientDropdown ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                  {showRecipientDropdown && (
                    <div className="recipient-dropdown" onMouseDown={(e) => e.preventDefault()}>
                      <div className="quick-select-btns">
                        <button type="button" className={roleFilter === 'all' ? 'active-filter' : ''} onClick={() => handleRoleFilter('all')}>All Staff</button>
                        <button type="button" className={roleFilter === 'admin' ? 'active-filter' : ''} onClick={() => handleRoleFilter('admin')}>Admins</button>
                        <button type="button" className={roleFilter === 'agent' ? 'active-filter' : ''} onClick={() => handleRoleFilter('agent')}>Agents</button>
                      </div>
                      <div className="recipient-list">
                        {(() => {
                          const searchTerm = (formData.recipient.split(',').pop() || '').trim().toLowerCase();
                          const filteredEmployees = employees.filter(emp => {
                            if (!emp.email) return false;
                            const matchesSearch = !searchTerm ||
                                                  (emp.full_name || '').toLowerCase().includes(searchTerm) ||
                                                  emp.email.toLowerCase().includes(searchTerm);
                            const matchesRole = roleFilter === 'all' ||
                                                (roleFilter === 'admin' && emp.role === 'admin') ||
                                                (roleFilter === 'agent' && emp.role === 'user');
                            return matchesSearch && matchesRole;
                          });
                          if (filteredEmployees.length === 0) {
                            return <div className="recipient-empty">No matching recipients</div>;
                          }
                          return filteredEmployees.map(emp => (
                            <button
                              type="button"
                              key={emp.id}
                              className="recipient-item"
                              onClick={() => selectRecipient(emp.email)}
                            >
                              <span className="recipient-name">{emp.full_name}</span>
                              <span className="recipient-email">{emp.email}</span>
                              <span className={`recipient-role ${emp.role}`}>{emp.role === 'admin' ? 'Admin' : 'Agent'}</span>
                            </button>
                          ));
                        })()}
                      </div>
                    </div>
                  )}
                </div>
                <div className="email-input-group">
                  <input
                    type="text"
                    name="subject"
                    placeholder="Subject"
                    className="email-input"
                    value={formData.subject}
                    onChange={handleInputChange}
                  />
                </div>
              </>
            )}

            {showFormatting && (
              <div className="email-formatting-toolbar">
                <button type="button" onClick={() => formatText('bold')} title="Bold"><Bold size={14} /></button>
                <button type="button" onClick={() => formatText('italic')} title="Italic"><Italic size={14} /></button>
                <button type="button" onClick={() => formatText('underline')} title="Underline"><Underline size={14} /></button>
              </div>
            )}

            <div className="email-textarea-group">
              <div
                className="email-textarea"
                contentEditable={true}
                ref={editorRef}
                style={{ minHeight: composeMode === 'announcement' ? '115px' : '150px', outline: 'none' }}
                data-placeholder="Description"
              ></div>
            </div>

            {attachment && (
              <div className="email-attachment-preview">
                <span className="attachment-name">📎 {attachment.name}</span>
                <button type="button" className="attachment-remove-btn" onClick={() => setAttachment(null)}><X size={14} /></button>
              </div>
            )}

            <div className="email-footer">
              <button
                type="button"
                className={`email-send-btn ${composeMode === 'announcement' ? 'is-announcement' : ''}`}
                onClick={sendEmail}
                disabled={loading}
              >
                {loading
                  ? 'Sending...'
                  : (composeMode === 'announcement' ? 'Send Announcement' : 'Send')}
                <Send size={14} style={{ marginLeft: '6px' }} />
              </button>
              <div className="email-footer-tools">
                {composeMode === 'normal' && (
                  <select className="template-select" onChange={handleTemplateChange} defaultValue="">
                    <option value="" disabled>Templates</option>
                    <option value="welcome">Welcome Email</option>
                    <option value="policy">Policy Update</option>
                    <option value="meeting">Team Meeting</option>
                  </select>
                )}
                <input
                  type="file"
                  accept=".pdf, image/png, image/jpeg, image/gif"
                  style={{ display: 'none' }}
                  ref={fileInputRef}
                  onChange={handleFileChange}
                />
                <button type="button" className="email-tool-btn" onClick={() => setShowFormatting(!showFormatting)} title="Format Text">
                  <Type size={16} />
                </button>
                <button type="button" className="email-tool-btn" onClick={() => fileInputRef.current.click()} title="Attach File">
                  <Paperclip size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {!isOpen && (
        <button className="floating-email-btn compose-btn" onClick={toggleOpen} aria-label="Compose Email">
          <Mail size={28} className="compose-icon" />
        </button>
      )}

      {statusModal.isOpen && (
        <div
          className="email-status-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeStatusModal();
          }}
        >
          <div className="email-status-modal" role="dialog" aria-modal="true" aria-labelledby="email-status-title">
            <button
              type="button"
              className="email-status-close"
              onClick={closeStatusModal}
              aria-label="Close modal"
            >
              <X size={18} />
            </button>

            <div className={`email-status-icon email-status-icon--${statusModal.type}`}>
              {statusModal.type === 'success' && <CheckCircle2 size={30} strokeWidth={2.2} />}
              {statusModal.type === 'error' && <AlertCircle size={30} strokeWidth={2.2} />}
              {statusModal.type === 'warning' && <AlertTriangle size={30} strokeWidth={2.2} />}
            </div>

            <h3 id="email-status-title" className="email-status-title">
              {statusModal.title}
            </h3>
            <p className="email-status-message">
              {statusModal.message}
            </p>

            <button
              type="button"
              className={`email-status-btn email-status-btn--${statusModal.type}`}
              onClick={closeStatusModal}
              autoFocus
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default FloatingEmail;
