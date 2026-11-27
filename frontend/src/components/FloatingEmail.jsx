import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, X, Send, Paperclip, Type, Bold, Italic, Underline, CheckCircle2, AlertCircle, AlertTriangle, FolderOpen, ChevronDown, ChevronUp } from 'lucide-react';
import axios from 'axios';
import './FloatingEmail.css';
import API_BASE from '../config/api';

const FloatingEmail = () => {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showFormatting, setShowFormatting] = useState(false);
  
  const fileInputRef = useRef(null);
  const editorRef = useRef(null);
  const recipientGroupRef = useRef(null);
  const recipientDismissedRef = useRef(false);
  
  const user = JSON.parse(localStorage.getItem('user')) || {};
  const defaultEmail = user.email || 'admin@gmail.com';

  const [formData, setFormData] = useState({
    from_email: defaultEmail,
    recipient: '',
    subject: ''
  });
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
          setEmployees(res.data.data);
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
            // If the logged-in admin's email is in the list, auto-select it. Otherwise pick the first one.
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

  const toggleOpen = () => {
    setIsOpen(!isOpen);
  };

  const closeWindow = (e) => {
    e.stopPropagation();
    recipientDismissedRef.current = false;
    setShowRecipientDropdown(false);
    setIsOpen(false);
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
    setRoleFilter('all'); // Reset filter on select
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

  const sendEmail = async () => {
    const message = editorRef.current ? editorRef.current.innerHTML : '';
    const plainText = editorRef.current ? editorRef.current.textContent.trim() : '';

    if (!formData.recipient.trim() || !formData.subject.trim() || !plainText) {
      openStatusModal('warning', 'Missing Information', 'Please fill in the recipient, subject, and message before sending.');
      return;
    }

    setLoading(true);

    const payload = new FormData();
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
        // Reset to first valid configured sender, NOT the logged-in user's raw email
        // (which may not be in the backend senderCredentials map)
        const resetSender = senderEmails.length > 0 ? senderEmails[0] : defaultEmail;
        setFormData({ from_email: resetSender, recipient: '', subject: '' });
        setAttachment(null);
        if (editorRef.current) editorRef.current.innerHTML = '';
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
        <div className="email-compose-window">
          <div className="email-header">
            <span className="email-title">New Message</span>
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
              <button className="email-action-btn" onClick={closeWindow}>
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="email-body">
            <div className="email-input-group" style={{ display: 'flex', alignItems: 'center', padding: '0 16px' }}>
              <span style={{ color: '#6b7280', fontSize: '0.85rem', marginRight: '8px', minWidth: '40px' }}>From:</span>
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
            
            {showFormatting && (
              <div className="email-formatting-toolbar">
                <button onClick={() => formatText('bold')} title="Bold"><Bold size={14} /></button>
                <button onClick={() => formatText('italic')} title="Italic"><Italic size={14} /></button>
                <button onClick={() => formatText('underline')} title="Underline"><Underline size={14} /></button>
              </div>
            )}
            
            <div className="email-textarea-group">
              <div 
                className="email-textarea"
                contentEditable={true}
                ref={editorRef}
                style={{ minHeight: '150px', outline: 'none' }}
                data-placeholder="Description"
              ></div>
            </div>

            {attachment && (
              <div className="email-attachment-preview">
                <span className="attachment-name">📎 {attachment.name}</span>
                <button className="attachment-remove-btn" onClick={() => setAttachment(null)}><X size={14}/></button>
              </div>
            )}

            <div className="email-footer">
              <button className="email-send-btn" onClick={sendEmail} disabled={loading}>
                {loading ? 'Sending...' : 'Send'} <Send size={14} style={{ marginLeft: '4px' }} />
              </button>
              <div className="email-footer-tools">
                <select className="template-select" onChange={handleTemplateChange} defaultValue="">
                  <option value="" disabled>Templates</option>
                  <option value="welcome">Welcome Email</option>
                  <option value="policy">Policy Update</option>
                  <option value="meeting">Team Meeting</option>
                </select>
                <input 
                  type="file" 
                  accept=".pdf, image/png, image/jpeg, image/gif" 
                  style={{ display: 'none' }} 
                  ref={fileInputRef}
                  onChange={handleFileChange}
                />
                <button className="email-tool-btn" onClick={() => setShowFormatting(!showFormatting)} title="Format Text">
                  <Type size={16} />
                </button>
                <button className="email-tool-btn" onClick={() => fileInputRef.current.click()} title="Attach File">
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
