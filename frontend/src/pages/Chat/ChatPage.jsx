import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Send,
  Search,
  MessageSquare,
  Pencil,
  Trash2,
  Check,
  CheckCheck,
  X,
  ArrowLeft,
  Users,
  Sparkles,
} from 'lucide-react';
import axios from 'axios';
import API_BASE from '../../config/api';
import { useNotification } from '../../context/NotificationContext';
import './ChatPage.css';

const QUICK_PROMPTS = [
  "Hi! Checking in on today's schedule.",
  'Could you review my latest DTR update?',
  'Quick question when you have a moment.',
];

const parseDbDate = (val) => {
  if (!val) return null;
  const normalized = String(val).includes('T') ? String(val) : String(val).replace(' ', 'T');
  const dt = new Date(normalized);
  return Number.isNaN(dt.getTime()) ? null : dt;
};

const formatRelativeListTime = (val) => {
  const dt = parseDbDate(val);
  if (!dt) return '';
  const now = new Date();
  const sameDay = dt.toDateString() === now.toDateString();
  if (sameDay) {
    return dt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const diffDays = Math.floor((now - dt) / 86400000);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return dt.toLocaleDateString('en-US', { weekday: 'short' });
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const formatDateDivider = (val) => {
  const dt = parseDbDate(val);
  if (!dt) return '';
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dt.toDateString() === now.toDateString()) return 'Today';
  if (dt.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
};

const resolveAvatarSrc = (picture) => {
  if (!picture) return null;
  if (picture.startsWith('http') || picture.startsWith('data:image')) return picture;
  if (picture.startsWith('img/')) return `/${picture}`;
  return `${API_BASE.replace('/api', '')}/${picture}`;
};

const ChatPage = () => {
  const { refreshNotifications } = useNotification();
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [unreadCounts, setUnreadCounts] = useState({});
  const [conversationsByPartner, setConversationsByPartner] = useState({});
  const [searchQuery, setSearchQuery] = useState('');
  const [directoryFilter, setDirectoryFilter] = useState('all'); // 'all' | 'unread' | 'online'

  // Edit & Delete states
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');
  const [deletingId, setDeletingId] = useState(null);

  const messagesEndRef = useRef(null);
  const editInputRef = useRef(null);
  const composerRef = useRef(null);

  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user'));
    } catch {
      return null;
    }
  }, []);

  const scrollToBottom = (smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  };

  const formatActiveStatus = (lastActive) => {
    if (!lastActive) return 'Offline';
    const activeDate = parseDbDate(lastActive);
    if (!activeDate) return 'Offline';
    const diffMins = Math.floor((Date.now() - activeDate.getTime()) / 60000);
    if (diffMins < 5) return 'Active now';
    if (diffMins < 60) return `Active ${diffMins}m ago`;
    if (diffMins < 1440) return `Active ${Math.floor(diffMins / 60)}h ago`;
    return `Active ${Math.floor(diffMins / 1440)}d ago`;
  };

  const isUserActive = (lastActive) => {
    if (!lastActive) return false;
    const activeDate = parseDbDate(lastActive);
    if (!activeDate) return false;
    const diffMins = Math.floor((Date.now() - activeDate.getTime()) / 60000);
    return diffMins >= -5 && diffMins < 5;
  };

  const getInitials = (name) => {
    if (!name) return '?';
    return name
      .trim()
      .split(/\s+/)
      .map((n) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();
  };

  const getAvatarColor = (name) => {
    if (!name) return 'linear-gradient(135deg, #64748b 0%, #475569 100%)';
    const colors = [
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
    return colors[Math.abs(hash) % colors.length];
  };

  // ── Fetch users ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const fetchUsers = async () => {
      try {
        const response = await axios.get(`${API_BASE}/employees.php?action=list`);
        if (response.data.status === 'success') {
          const otherUsers = response.data.data.filter((u) => String(u.id) !== String(user?.id));
          setEmployees(otherUsers);
        }
      } catch (error) {
        console.error('Error fetching users:', error);
      }
    };
    if (user?.id) fetchUsers();
  }, [user?.id]);

  // ── Conversation summaries & unread counts ──────────────────────────────────
  const fetchConversationMeta = useCallback(async () => {
    if (!user?.id) return;
    try {
      const [convRes, unreadRes] = await Promise.all([
        axios.post(`${API_BASE}/chat.php`, {
          action: 'get_conversations',
          user_id: user.id,
        }),
        axios.post(`${API_BASE}/chat.php`, {
          action: 'get_unread_counts',
          user_id: user.id,
        }),
      ]);

      if (convRes.data?.status === 'success' && Array.isArray(convRes.data.data)) {
        const map = {};
        convRes.data.data.forEach((item) => {
          map[String(item.partner_id)] = item;
        });
        setConversationsByPartner(map);
      }

      if (unreadRes.data?.status === 'success' && Array.isArray(unreadRes.data.data)) {
        const counts = {};
        unreadRes.data.data.forEach((item) => {
          counts[String(item.sender_id)] = Number(item.count) || 0;
        });
        setUnreadCounts(counts);
      }
    } catch (error) {
      console.error('Error fetching conversation metadata:', error);
    }
  }, [user?.id]);

  useEffect(() => {
    if (user?.id) {
      fetchConversationMeta();
      const interval = setInterval(() => {
        if (!document.hidden) fetchConversationMeta();
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [user?.id, fetchConversationMeta]);

  // ── Fetch messages for active conversation ───────────────────────────────────
  const fetchMessages = useCallback(async () => {
    if (!selectedEmployee?.id || !user?.id) return;
    try {
      const response = await axios.post(`${API_BASE}/chat.php`, {
        action: 'get_messages',
        user_id: user.id,
        chat_partner_id: selectedEmployee.id,
      });
      if (response.data.status === 'success') {
        setMessages(response.data.messages);
        const hasUnread = response.data.messages.some(
          (msg) =>
            String(msg.sender_id) === String(selectedEmployee.id) &&
            String(msg.receiver_id) === String(user.id) &&
            parseInt(msg.is_read, 10) === 0
        );
        if (hasUnread) {
          axios
            .post(`${API_BASE}/chat.php`, {
              action: 'mark_read',
              user_id: user.id,
              chat_partner_id: selectedEmployee.id,
            })
            .then(() => {
              fetchConversationMeta();
              if (refreshNotifications) refreshNotifications();
            });
        }
      }
    } catch (error) {
      console.error('Error fetching messages:', error);
    }
  }, [selectedEmployee?.id, user?.id, fetchConversationMeta, refreshNotifications]);

  useEffect(() => {
    if (selectedEmployee?.id) {
      fetchMessages();
      const interval = setInterval(() => {
        if (!document.hidden) fetchMessages();
      }, 5000);
      return () => clearInterval(interval);
    }
    setMessages([]);
  }, [selectedEmployee?.id, fetchMessages]);

  useEffect(() => {
    scrollToBottom(true);
  }, [messages.length, selectedEmployee?.id]);

  useEffect(() => {
    if (editingId !== null && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  // Auto-resize composer textarea
  useEffect(() => {
    if (!composerRef.current) return;
    composerRef.current.style.height = 'auto';
    composerRef.current.style.height = `${Math.min(composerRef.current.scrollHeight, 120)}px`;
  }, [message]);

  // ── Send ──────────────────────────────────────────────────────────────────────
  const sendTextMessage = async (textToSend) => {
    const trimmed = textToSend.trim();
    if (!trimmed || !user?.id || !selectedEmployee?.id) return;
    const newMessage = {
      action: 'send_message',
      receiver_id: selectedEmployee.id,
      sender_id: user.id,
      sender_name: user.full_name || user.username || 'User',
      sender_role: user.role,
      message: trimmed,
    };
    const optimisticId = `temp-${Date.now()}`;
    const optimisticMsg = {
      ...newMessage,
      id: optimisticId,
      created_at: new Date().toISOString(),
      is_read: 0,
    };
    setMessages((prev) => [...prev, optimisticMsg]);
    setMessage('');
    try {
      const response = await axios.post(`${API_BASE}/chat.php`, newMessage);
      if (response.data.status === 'success') {
        setMessages((prev) =>
          prev.map((m) => (m.id === optimisticId ? response.data.data : m))
        );
        fetchConversationMeta();
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        setMessage(trimmed);
      }
    } catch (error) {
      console.error('Error sending message:', error);
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setMessage(trimmed);
    }
  };

  const handleSend = () => sendTextMessage(message);

  // ── Edit ──────────────────────────────────────────────────────────────────────
  const startEdit = (msg) => {
    setEditingId(msg.id);
    setEditText(msg.message);
    setDeletingId(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditText('');
  };

  const saveEdit = async (msgId) => {
    if (!editText.trim()) return;
    const original = messages.find((m) => m.id === msgId);
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, message: editText.trim(), is_edited: 1 } : m))
    );
    setEditingId(null);
    setEditText('');
    try {
      const res = await axios.post(`${API_BASE}/chat.php`, {
        action: 'edit_message',
        message_id: msgId,
        sender_id: user.id,
        message: editText.trim(),
      });
      if (res.data.status !== 'success') {
        setMessages((prev) => prev.map((m) => (m.id === msgId ? original : m)));
      } else {
        fetchConversationMeta();
      }
    } catch (err) {
      console.error('Error editing message:', err);
      setMessages((prev) => prev.map((m) => (m.id === msgId ? original : m)));
    }
  };

  // ── Delete ────────────────────────────────────────────────────────────────────
  const confirmDelete = (msgId) => {
    setDeletingId(msgId);
    setEditingId(null);
  };

  const cancelDelete = () => setDeletingId(null);

  const executeDelete = async (msgId) => {
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, _deleting: true } : m)));
    setDeletingId(null);
    setTimeout(async () => {
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      try {
        await axios.post(`${API_BASE}/chat.php`, {
          action: 'delete_message',
          message_id: msgId,
          sender_id: user.id,
        });
        fetchConversationMeta();
      } catch (err) {
        console.error('Error deleting message:', err);
        fetchMessages();
      }
    }, 300);
  };

  // ── Derived directory metrics & sorted list ─────────────────────────────────
  const totalUnread = useMemo(
    () => Object.values(unreadCounts).reduce((sum, n) => sum + (Number(n) || 0), 0),
    [unreadCounts]
  );

  const onlineCount = useMemo(
    () => employees.filter((e) => isUserActive(e.last_active)).length,
    [employees]
  );

  const sortedAndFilteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = employees.filter((emp) => {
      const name = (emp.full_name || emp.username || '').toLowerCase();
      const role = emp.role?.toLowerCase() === 'admin' ? 'administrator' : 'employee';
      const matchesSearch = !q || name.includes(q) || role.includes(q);
      if (!matchesSearch) return false;

      const unread = unreadCounts[String(emp.id)] || 0;
      if (directoryFilter === 'unread') return unread > 0;
      if (directoryFilter === 'online') return isUserActive(emp.last_active);
      return true;
    });

    return [...list].sort((a, b) => {
      const unreadA = unreadCounts[String(a.id)] || 0;
      const unreadB = unreadCounts[String(b.id)] || 0;
      if (unreadA !== unreadB) return unreadB - unreadA;

      const convA = conversationsByPartner[String(a.id)];
      const convB = conversationsByPartner[String(b.id)];
      const timeA = convA?.last_created_at ? parseDbDate(convA.last_created_at)?.getTime() || 0 : 0;
      const timeB = convB?.last_created_at ? parseDbDate(convB.last_created_at)?.getTime() || 0 : 0;
      if (timeA !== timeB) return timeB - timeA;

      const activeA = isUserActive(a.last_active) ? 1 : 0;
      const activeB = isUserActive(b.last_active) ? 1 : 0;
      if (activeA !== activeB) return activeB - activeA;

      return (a.full_name || a.username || '').localeCompare(b.full_name || b.username || '');
    });
  }, [employees, searchQuery, directoryFilter, unreadCounts, conversationsByPartner]);

  const quickStartColleagues = useMemo(() => {
    return sortedAndFilteredEmployees.slice(0, 3);
  }, [sortedAndFilteredEmployees]);

  // ── Render message item with date divider & grouping ────────────────────────
  const renderMessages = () => {
    let lastDateLabel = '';

    return messages.map((msg, index) => {
      const isSent = String(msg.sender_id) === String(user?.id);
      const isEditing = editingId === msg.id;
      const isConfirmingDelete = deletingId === msg.id;
      const dateLabel = formatDateDivider(msg.created_at);
      const showDateDivider = dateLabel && dateLabel !== lastDateLabel;
      if (dateLabel) lastDateLabel = dateLabel;

      const prevMsg = messages[index - 1];
      const nextMsg = messages[index + 1];
      const sameSenderAsPrev =
        prevMsg &&
        !showDateDivider &&
        String(prevMsg.sender_id) === String(msg.sender_id);
      const sameSenderAsNext =
        nextMsg &&
        formatDateDivider(nextMsg.created_at) === dateLabel &&
        String(nextMsg.sender_id) === String(msg.sender_id);

      const isRead = parseInt(msg.is_read, 10) === 1;
      const isUnreadIncoming =
        String(msg.receiver_id) === String(user?.id) && parseInt(msg.is_read, 10) === 0;

      return (
        <React.Fragment key={msg.id || index}>
          {showDateDivider && (
            <div className="chat-date-divider">
              <span>{dateLabel}</span>
            </div>
          )}

          <div
            className={`chat-message-wrapper ${isSent ? 'sent-wrapper' : 'received-wrapper'} ${
              sameSenderAsPrev ? 'grouped-prev' : ''
            } ${sameSenderAsNext ? 'grouped-next' : ''} ${msg._deleting ? 'msg-fade-out' : ''}`}
          >
            {isSent && !isEditing && !isConfirmingDelete && (
              <div className="msg-actions">
                <button
                  type="button"
                  className="msg-action-btn edit-btn"
                  title="Edit message"
                  onClick={() => startEdit(msg)}
                >
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  className="msg-action-btn delete-btn"
                  title="Delete message"
                  onClick={() => confirmDelete(msg.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )}

            {isConfirmingDelete && (
              <div className="delete-confirm-bar">
                <span>Delete this message?</span>
                <button
                  type="button"
                  className="confirm-yes-btn"
                  onClick={() => executeDelete(msg.id)}
                >
                  <Trash2 size={12} /> Delete
                </button>
                <button type="button" className="confirm-no-btn" onClick={cancelDelete}>
                  <X size={12} /> Cancel
                </button>
              </div>
            )}

            <div
              className={`chat-message ${isSent ? 'sent' : 'received'} ${
                isUnreadIncoming ? 'unread-highlight' : ''
              }`}
            >
              {!isSent && !sameSenderAsPrev && (
                <div className="message-sender">{msg.sender_name}</div>
              )}

              {isEditing ? (
                <div className="edit-inline-wrapper">
                  <input
                    ref={editInputRef}
                    className="edit-inline-input"
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') saveEdit(msg.id);
                      if (e.key === 'Escape') cancelEdit();
                    }}
                    maxLength={2000}
                  />
                  <div className="edit-inline-actions">
                    <button
                      type="button"
                      className="edit-save-btn"
                      onClick={() => saveEdit(msg.id)}
                      title="Save"
                    >
                      <Check size={14} />
                    </button>
                    <button
                      type="button"
                      className="edit-cancel-btn"
                      onClick={cancelEdit}
                      title="Cancel"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              ) : (
                <p>{msg.message}</p>
              )}

              <span className="message-meta">
                {parseInt(msg.is_edited, 10) === 1 && <em className="edited-label">edited · </em>}
                {parseDbDate(msg.created_at)?.toLocaleTimeString([], {
                  hour: 'numeric',
                  minute: '2-digit',
                })}
                {isSent && (
                  <span className={`read-receipt ${isRead ? 'is-read' : ''}`} title={isRead ? 'Read' : 'Sent'}>
                    {isRead ? <CheckCheck size={12} /> : <Check size={12} />}
                  </span>
                )}
              </span>
            </div>
          </div>
        </React.Fragment>
      );
    });
  };

  return (
    <div className="chat-page-container fade-in">
      <div className={`chat-workspace ${selectedEmployee ? 'has-active-chat' : ''}`}>
        {/* Left Directory / Threads Panel */}
        <aside className="chat-sidebar">
          <div className="chat-sidebar-header">
            <div className="chat-sidebar-title-row">
              <div className="chat-sidebar-heading">
                <span className="chat-heading-icon">
                  <MessageSquare size={17} />
                </span>
                <div>
                  <h2>Messages</h2>
                  <p>{employees.length} team members · {onlineCount} online</p>
                </div>
              </div>
              {totalUnread > 0 && (
                <span className="chat-total-unread-pill">{totalUnread} new</span>
              )}
            </div>

            <div className="chat-search-box">
              <Search size={15} className="chat-search-icon" />
              <input
                type="text"
                className="chat-search-input"
                placeholder="Search colleagues..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search colleagues"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="chat-search-clear"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="chat-filter-pills" role="tablist" aria-label="Filter conversations">
              <button
                type="button"
                role="tab"
                aria-selected={directoryFilter === 'all'}
                className={`chat-filter-pill ${directoryFilter === 'all' ? 'active' : ''}`}
                onClick={() => setDirectoryFilter('all')}
              >
                All ({employees.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={directoryFilter === 'unread'}
                className={`chat-filter-pill ${directoryFilter === 'unread' ? 'active' : ''}`}
                onClick={() => setDirectoryFilter('unread')}
              >
                Unread {totalUnread > 0 ? `(${totalUnread})` : ''}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={directoryFilter === 'online'}
                className={`chat-filter-pill ${directoryFilter === 'online' ? 'active' : ''}`}
                onClick={() => setDirectoryFilter('online')}
              >
                Online ({onlineCount})
              </button>
            </div>
          </div>

          <div className="employee-list custom-scrollbar">
            {sortedAndFilteredEmployees.length === 0 ? (
              <div className="directory-empty">
                <Users size={26} />
                <p>No colleagues match this filter.</p>
              </div>
            ) : (
              sortedAndFilteredEmployees.map((emp) => {
                const name = (emp.full_name || emp.username || 'Employee').trim();
                const avatarSrc = resolveAvatarSrc(emp.profile_picture);
                const activeNow = isUserActive(emp.last_active);
                const unread = unreadCounts[String(emp.id)] || 0;
                const conv = conversationsByPartner[String(emp.id)];
                const isSelected = String(selectedEmployee?.id) === String(emp.id);
                const isLastFromMe = conv && String(conv.last_sender_id) === String(user?.id);

                return (
                  <button
                    key={emp.id}
                    type="button"
                    className={`employee-item ${isSelected ? 'active' : ''} ${
                      unread > 0 ? 'has-unread' : ''
                    }`}
                    onClick={() => setSelectedEmployee(emp)}
                  >
                    <div className="employee-avatar-wrap">
                      <div
                        className="employee-avatar"
                        style={{ background: avatarSrc ? 'none' : getAvatarColor(name) }}
                      >
                        {avatarSrc ? (
                          <img src={avatarSrc} alt={name} />
                        ) : (
                          <span className="avatar-initials">{getInitials(name)}</span>
                        )}
                      </div>
                      <span
                        className={`avatar-presence-dot ${activeNow ? 'online' : 'offline'}`}
                        title={formatActiveStatus(emp.last_active)}
                      />
                    </div>

                    <div className="employee-details">
                      <div className="employee-top-line">
                        <span className="employee-name">{name}</span>
                        <span className="employee-last-time">
                          {conv?.last_created_at ? formatRelativeListTime(conv.last_created_at) : ''}
                        </span>
                      </div>

                      <div className="employee-bottom-line">
                        <span className={`employee-preview ${unread > 0 ? 'unread-text' : ''}`}>
                          {conv?.last_message
                            ? `${isLastFromMe ? 'You: ' : ''}${conv.last_message}`
                            : emp.role?.toLowerCase() === 'admin'
                              ? 'Administrator'
                              : 'Employee'}
                        </span>
                        {unread > 0 && (
                          <span className="employee-unread-badge">
                            {unread > 99 ? '99+' : unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Conversation Canvas */}
        <section className="chat-main">
          {!selectedEmployee ? (
            <div className="chat-placeholder">
              <div className="placeholder-badge">
                <MessageSquare size={32} />
              </div>
              <h2>Team Messages</h2>
              <p>
                Select a colleague from the directory to start a direct conversation, coordinate
                shifts, or follow up on requests.
              </p>

              <div className="placeholder-stats">
                <span>
                  <span className="stat-dot online" />
                  {onlineCount} active now
                </span>
                <span>
                  <span className="stat-dot unread" />
                  {totalUnread} unread {totalUnread === 1 ? 'message' : 'messages'}
                </span>
              </div>

              {quickStartColleagues.length > 0 && (
                <div className="placeholder-quick-picks">
                  <span className="quick-picks-label">Quick start</span>
                  <div className="quick-picks-grid">
                    {quickStartColleagues.map((emp) => {
                      const name = (emp.full_name || emp.username || 'Employee').trim();
                      const avatarSrc = resolveAvatarSrc(emp.profile_picture);
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          className="quick-pick-card"
                          onClick={() => setSelectedEmployee(emp)}
                        >
                          <div
                            className="quick-pick-avatar"
                            style={{ background: avatarSrc ? 'none' : getAvatarColor(name) }}
                          >
                            {avatarSrc ? (
                              <img src={avatarSrc} alt={name} />
                            ) : (
                              <span>{getInitials(name)}</span>
                            )}
                          </div>
                          <div className="quick-pick-meta">
                            <strong>{name}</strong>
                            <span>
                              {isUserActive(emp.last_active)
                                ? 'Active now'
                                : emp.role?.toLowerCase() === 'admin'
                                  ? 'Administrator'
                                  : 'Employee'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <header className="chat-header">
                <div className="chat-header-left">
                  <button
                    type="button"
                    className="chat-mobile-back"
                    onClick={() => setSelectedEmployee(null)}
                    aria-label="Back to directory"
                  >
                    <ArrowLeft size={18} />
                  </button>

                  <div className="employee-avatar-wrap">
                    <div
                      className="chat-header-avatar"
                      style={{
                        background: resolveAvatarSrc(selectedEmployee.profile_picture)
                          ? 'none'
                          : getAvatarColor(selectedEmployee.full_name || selectedEmployee.username),
                      }}
                    >
                      {resolveAvatarSrc(selectedEmployee.profile_picture) ? (
                        <img
                          src={resolveAvatarSrc(selectedEmployee.profile_picture)}
                          alt={selectedEmployee.full_name || selectedEmployee.username}
                        />
                      ) : (
                        <span className="avatar-initials">
                          {getInitials(selectedEmployee.full_name || selectedEmployee.username)}
                        </span>
                      )}
                    </div>
                    <span
                      className={`avatar-presence-dot ${
                        isUserActive(selectedEmployee.last_active) ? 'online' : 'offline'
                      }`}
                    />
                  </div>

                  <div className="chat-header-info">
                    <div className="chat-header-name-row">
                      <span className="chat-title">
                        {(selectedEmployee.full_name || selectedEmployee.username).trim()}
                      </span>
                      <span className="chat-role-chip">
                        {selectedEmployee.role?.toLowerCase() === 'admin'
                          ? 'Admin'
                          : selectedEmployee.employee_type || 'Employee'}
                      </span>
                    </div>
                    <span
                      className={`chat-status ${
                        isUserActive(selectedEmployee.last_active) ? 'status-active' : 'status-offline'
                      }`}
                    >
                      {formatActiveStatus(selectedEmployee.last_active)}
                    </span>
                  </div>
                </div>
              </header>

              <div className="chat-body custom-scrollbar">
                {messages.length === 0 ? (
                  <div className="chat-thread-empty">
                    <div className="thread-empty-icon">
                      <Sparkles size={22} />
                    </div>
                    <h3>
                      Start a conversation with{' '}
                      {(selectedEmployee.full_name || selectedEmployee.username).trim()}
                    </h3>
                    <p>Send a message below or pick a quick starter:</p>
                    <div className="thread-starter-chips">
                      {QUICK_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          className="starter-chip"
                          onClick={() => sendTextMessage(prompt)}
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="chat-messages">
                    {renderMessages()}
                    <div ref={messagesEndRef} />
                  </div>
                )}
              </div>

              <footer className="chat-footer">
                <div className="chat-composer-shell">
                  <textarea
                    ref={composerRef}
                    rows={1}
                    placeholder={`Message ${(selectedEmployee.full_name || selectedEmployee.username).trim()}...`}
                    className="chat-input"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="chat-send-btn"
                    onClick={handleSend}
                    disabled={!message.trim()}
                    aria-label="Send message"
                  >
                    <Send size={16} />
                  </button>
                </div>
                <span className="chat-composer-hint">
                  Press Enter to send · Shift+Enter for new line
                </span>
              </footer>
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default ChatPage;
