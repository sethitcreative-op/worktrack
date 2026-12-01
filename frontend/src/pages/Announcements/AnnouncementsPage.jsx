import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import axios from 'axios';
import {
  Megaphone,
  Image as ImageIcon,
  Send,
  Pin,
  PinOff,
  Edit3,
  Trash2,
  MessageCircle,
  Search,
  X,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Plus,
  Maximize2,
  Sparkles,
  SlidersHorizontal,
  Mail,
  MailCheck,
  Loader2,
} from 'lucide-react';
import API_BASE from '../../config/api';
import { useNotification } from '../../context/NotificationContext';
import AnnouncementEmailOptions from './AnnouncementEmailOptions';
import './AnnouncementsPage.css';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const REACTIONS = [
  { type: 'like', emoji: '👍', label: 'Like' },
  { type: 'love', emoji: '❤️', label: 'Love' },
  { type: 'celebrate', emoji: '🎉', label: 'Celebrate' },
  { type: 'support', emoji: '🙌', label: 'Support' },
  { type: 'wow', emoji: '😮', label: 'Wow' },
];

const resolveMediaSrc = (path) => {
  if (!path) return null;
  if (path.startsWith('http') || path.startsWith('data:image')) return path;
  if (path.startsWith('img/')) return `/${path}`;
  return `${API_BASE.replace('/api', '')}/${path}`;
};

const getAnnouncementImageSrc = (ann) => {
  if (!ann?.image_path) return null;
  return `${API_BASE}/announcements.php?action=image&id=${ann.id}&v=${encodeURIComponent(ann.image_path)}`;
};

const formatDateTime = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(String(dateStr).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
};

const formatRelativeTime = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(String(dateStr).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '';
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const diffDays = Math.floor(diffSec / 86400);
  if (diffDays < 7) return `${diffDays}d ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const AnnouncementsPage = () => {
  const { addNotification } = useNotification();
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('user')) || {};
    } catch {
      return {};
    }
  }, []);
  const isAdmin = user?.role === 'admin';
  const currentUserPic = user?.profile_picture ? resolveMediaSrc(user.profile_picture) : null;

  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'pinned' | 'media'
  const [sortMode, setSortMode] = useState('newest'); // 'newest' | 'engaged'

  // Admin Create/Edit Modal state
  const [showComposerModal, setShowComposerModal] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formPinned, setFormPinned] = useState(false);
  const [formImageFile, setFormImageFile] = useState(null);
  const [formImagePreview, setFormImagePreview] = useState(null);
  const [removeExistingImage, setRemoveExistingImage] = useState(false);
  const [formSendEmail, setFormSendEmail] = useState(true);
  const [formFromEmail, setFormFromEmail] = useState('');
  const [formCategoryPreset, setFormCategoryPreset] = useState('General Announcement');
  const [formCustomCategory, setFormCustomCategory] = useState('');
  const [formSendScope, setFormSendScope] = useState('all'); // 'all' | 'specific'
  const [formSelectedIds, setFormSelectedIds] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');
  const fileInputRef = useRef(null);

  // Admin Email Data & Send-Existing-Announcement Modal state
  const [senderEmails, setSenderEmails] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [emailTarget, setEmailTarget] = useState(null);
  const [sendModalFromEmail, setSendModalFromEmail] = useState('');
  const [sendModalCategoryPreset, setSendModalCategoryPreset] = useState('General Announcement');
  const [sendModalCustomCategory, setSendModalCustomCategory] = useState('');
  const [sendModalScope, setSendModalScope] = useState('all');
  const [sendModalSelectedIds, setSendModalSelectedIds] = useState([]);
  const [sendModalSubmitting, setSendModalSubmitting] = useState(false);
  const [sendModalError, setSendModalError] = useState('');

  // Comments & Lightbox & Delete confirm
  const [commentInputs, setCommentInputs] = useState({});
  const [commentSubmitting, setCommentSubmitting] = useState({});
  const [expandedComments, setExpandedComments] = useState({});
  const [lightboxImage, setLightboxImage] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [feedbackBanner, setFeedbackBanner] = useState(null);
  const bannerTimerRef = useRef(null);

  const defaultSenderEmail = useMemo(() => {
    if (senderEmails.length === 0) return '';
    if (user?.email && senderEmails.includes(user.email)) return user.email;
    return senderEmails[0];
  }, [senderEmails, user?.email]);

  const activeEmployees = useMemo(
    () => employees.filter((emp) => String(emp.is_active ?? 1) === '1'),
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
    () =>
      activeEmployees.filter((emp) => {
        const email = (emp.email || '').trim();
        return !email || !EMAIL_REGEX.test(email);
      }),
    [activeEmployees]
  );

  useEffect(() => {
    if (!isAdmin) return;
    const loadEmailMeta = async () => {
      try {
        const [sendersRes, employeesRes] = await Promise.all([
          axios.get(`${API_BASE}/mailer.php`),
          axios.get(`${API_BASE}/employees.php?action=list`),
        ]);
        if (sendersRes.data?.status === 'success' && Array.isArray(sendersRes.data.emails)) {
          setSenderEmails(sendersRes.data.emails);
        }
        if (employeesRes.data?.status === 'success' && Array.isArray(employeesRes.data.data)) {
          setEmployees(employeesRes.data.data);
        }
      } catch (err) {
        console.error('Failed to load email metadata for announcements:', err);
      }
    };
    loadEmailMeta();
  }, [isAdmin]);

  useEffect(() => {
    if (defaultSenderEmail) {
      setFormFromEmail((prev) => prev || defaultSenderEmail);
      setSendModalFromEmail((prev) => prev || defaultSenderEmail);
    }
  }, [defaultSenderEmail]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, []);

  const fetchAnnouncements = useCallback(async () => {
    try {
      const res = await axios.get(`${API_BASE}/announcements.php`, {
        params: { user_id: user?.id || 0 },
      });
      if (res.data.status === 'success') {
        setAnnouncements(res.data.data || []);
      }
    } catch (err) {
      console.error('Failed to fetch announcements:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    fetchAnnouncements();
    const interval = setInterval(fetchAnnouncements, 20000);
    return () => clearInterval(interval);
  }, [fetchAnnouncements]);

  const showBanner = (type, message, durationMs = 5500) => {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
    }
    setFeedbackBanner({ type, message });
    bannerTimerRef.current = setTimeout(() => {
      setFeedbackBanner(null);
      bannerTimerRef.current = null;
    }, durationMs);
  };

  const openCreateModal = () => {
    setEditingAnnouncement(null);
    setFormTitle('');
    setFormDescription('');
    setFormPinned(false);
    setFormImageFile(null);
    setFormImagePreview(null);
    setRemoveExistingImage(false);
    setFormSendEmail(true);
    setFormFromEmail(defaultSenderEmail);
    setFormCategoryPreset('General Announcement');
    setFormCustomCategory('');
    setFormSendScope('all');
    setFormSelectedIds([]);
    setModalError('');
    setShowComposerModal(true);
  };

  const openEditModal = (ann) => {
    setEditingAnnouncement(ann);
    setFormTitle(ann.title || '');
    setFormDescription(ann.description || '');
    setFormPinned(Number(ann.is_pinned) === 1);
    setFormImageFile(null);
    setFormImagePreview(ann.image_path ? getAnnouncementImageSrc(ann) : null);
    setRemoveExistingImage(false);
    setFormSendEmail(false);
    setFormFromEmail(defaultSenderEmail);
    setFormCategoryPreset('General Announcement');
    setFormCustomCategory('');
    setFormSendScope('all');
    setFormSelectedIds([]);
    setModalError('');
    setShowComposerModal(true);
  };

  const closeComposerModal = () => {
    if (submitting) return;
    setModalError('');
    setShowComposerModal(false);
    setEditingAnnouncement(null);
  };

  const openSendEmailModal = (ann) => {
    setEmailTarget(ann);
    setSendModalFromEmail(defaultSenderEmail);
    setSendModalCategoryPreset('General Announcement');
    setSendModalCustomCategory('');
    setSendModalScope('all');
    setSendModalSelectedIds([]);
    setSendModalError('');
  };

  const closeSendEmailModal = () => {
    if (sendModalSubmitting) return;
    setEmailTarget(null);
    setSendModalError('');
  };

  const toggleFormEmployee = (emp) => {
    const cleanEmail = (emp.email || '').trim();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) return;
    setFormSelectedIds((prev) =>
      prev.includes(emp.id) ? prev.filter((id) => id !== emp.id) : [...prev, emp.id]
    );
  };

  const toggleSendModalEmployee = (emp) => {
    const cleanEmail = (emp.email || '').trim();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) return;
    setSendModalSelectedIds((prev) =>
      prev.includes(emp.id) ? prev.filter((id) => id !== emp.id) : [...prev, emp.id]
    );
  };

  const handleImagePick = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
    if (!allowed.includes(file.type)) {
      showBanner('error', 'Please select a valid JPG, PNG, GIF, or WEBP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showBanner('error', 'Image size must be 5 MB or less.');
      return;
    }
    setFormImageFile(file);
    setRemoveExistingImage(false);
    const reader = new FileReader();
    reader.onload = () => setFormImagePreview(reader.result);
    reader.readAsDataURL(file);
  };

  const clearSelectedImage = () => {
    setFormImageFile(null);
    setFormImagePreview(null);
    if (editingAnnouncement?.image_path) {
      setRemoveExistingImage(true);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSaveAnnouncement = async (e) => {
    e.preventDefault();
    if (!isAdmin) return;

    setModalError('');

    if (!formTitle.trim() || !formDescription.trim()) {
      setModalError('Please fill in both title and description.');
      return;
    }

    const resolvedCategory =
      formCategoryPreset === 'Specific' ? formCustomCategory.trim() : formCategoryPreset;

    if (formSendEmail) {
      if (!formFromEmail) {
        setModalError('Please select a sender email account.');
        return;
      }
      if (!resolvedCategory) {
        setModalError('Please enter a custom email category label.');
        return;
      }
      if (formSendScope === 'all' && registeredEmployees.length === 0) {
        setModalError('No active employees have a registered valid email address.');
        return;
      }
      if (formSendScope === 'specific' && formSelectedIds.length === 0) {
        setModalError('Please select at least one employee to email.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = new FormData();
      payload.append('action', editingAnnouncement ? 'update' : 'create');
      payload.append('user_id', user.id);
      if (editingAnnouncement) {
        payload.append('id', editingAnnouncement.id);
        payload.append('remove_image', removeExistingImage ? '1' : '0');
      }
      payload.append('title', formTitle.trim());
      payload.append('description', formDescription.trim());
      payload.append('is_pinned', formPinned ? '1' : '0');
      if (formImageFile) {
        payload.append('image', formImageFile);
      }

      if (formSendEmail) {
        payload.append('send_email', '1');
        payload.append('from_email', formFromEmail);
        payload.append('announcement_type', resolvedCategory);
        payload.append('send_scope', formSendScope);
        if (formSendScope === 'specific') {
          payload.append('recipient_user_ids', JSON.stringify(formSelectedIds));
        }
      } else {
        payload.append('send_email', '0');
      }

      const res = await axios.post(`${API_BASE}/announcements.php`, payload);

      if (res.data && typeof res.data === 'object' && res.data.status === 'success') {
        setShowComposerModal(false);
        setEditingAnnouncement(null);
        await fetchAnnouncements();
        window.dispatchEvent(new Event('announcementsUpdated'));

        const emailRes = res.data.email_result;
        if (emailRes?.sent_count > 0) {
          window.dispatchEvent(new Event('sentEmailCreated'));
        }

        const isEmailIssue =
          emailRes?.email_requested &&
          (emailRes.email_status === 'error' || emailRes.email_status === 'partial');

        showBanner(
          isEmailIssue ? 'warning' : 'success',
          res.data.message || 'Announcement saved.',
          isEmailIssue ? 9000 : 5500
        );
      } else if (typeof res.data === 'string') {
        setModalError('Server returned a non-JSON response. Please make sure backend/api/announcements.php is uploaded and accessible.');
      } else {
        setModalError(res.data?.message || 'Unable to save announcement.');
      }
    } catch (err) {
      console.error('Error saving announcement:', err);
      setModalError(err.response?.data?.message || err.message || 'Error saving announcement.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendExistingEmail = async (e) => {
    e.preventDefault();
    if (!isAdmin || !emailTarget) return;

    setSendModalError('');

    const resolvedCategory =
      sendModalCategoryPreset === 'Specific'
        ? sendModalCustomCategory.trim()
        : sendModalCategoryPreset;

    if (!sendModalFromEmail) {
      setSendModalError('Please select a sender email account.');
      return;
    }
    if (!resolvedCategory) {
      setSendModalError('Please enter a custom email category label.');
      return;
    }
    if (sendModalScope === 'all' && registeredEmployees.length === 0) {
      setSendModalError('No active employees have a registered valid email address.');
      return;
    }
    if (sendModalScope === 'specific' && sendModalSelectedIds.length === 0) {
      setSendModalError('Please select at least one employee to email.');
      return;
    }

    setSendModalSubmitting(true);
    try {
      const res = await axios.post(`${API_BASE}/announcements.php`, {
        action: 'send_email',
        id: emailTarget.id,
        user_id: user.id,
        from_email: sendModalFromEmail,
        announcement_type: resolvedCategory,
        send_scope: sendModalScope,
        recipient_user_ids: sendModalScope === 'specific' ? sendModalSelectedIds : [],
      });

      if (res.data && typeof res.data === 'object' && res.data.status === 'success') {
        setEmailTarget(null);
        await fetchAnnouncements();
        window.dispatchEvent(new Event('sentEmailCreated'));
        const isPartial = res.data.email_result?.email_status === 'partial';
        showBanner(
          isPartial ? 'warning' : 'success',
          res.data.message || 'Announcement email sent.',
          isPartial ? 9000 : 5500
        );
      } else {
        setSendModalError(res.data?.message || 'Unable to send announcement email.');
      }
    } catch (err) {
      console.error('Error emailing existing announcement:', err);
      setSendModalError(err.response?.data?.message || err.message || 'Error sending announcement email.');
    } finally {
      setSendModalSubmitting(false);
    }
  };

  const handleTogglePin = async (ann) => {
    if (!isAdmin) return;
    try {
      const res = await axios.post(`${API_BASE}/announcements.php`, {
        action: 'toggle_pin',
        id: ann.id,
        user_id: user.id,
      });
      if (res.data.status === 'success') {
        await fetchAnnouncements();
      }
    } catch (err) {
      console.error('Pin toggle failed:', err);
    }
  };

  const handleDeleteAnnouncement = async () => {
    if (!isAdmin || !deleteTarget) return;
    try {
      const res = await axios.post(`${API_BASE}/announcements.php`, {
        action: 'delete',
        id: deleteTarget.id,
        user_id: user.id,
      });
      if (res.data.status === 'success') {
        setDeleteTarget(null);
        await fetchAnnouncements();
        window.dispatchEvent(new Event('announcementsUpdated'));
        showBanner('success', 'Announcement deleted.');
      } else {
        showBanner('error', res.data.message || 'Failed to delete announcement.');
      }
    } catch (err) {
      console.error('Delete announcement error:', err);
      showBanner('error', 'Failed to delete announcement.');
    }
  };

  const handleToggleReaction = async (announcementId, reactionType) => {
    if (!user?.id) return;
    try {
      const res = await axios.post(`${API_BASE}/announcements.php`, {
        action: 'toggle_reaction',
        announcement_id: announcementId,
        user_id: user.id,
        reaction_type: reactionType,
      });

      if (res.data.status === 'success') {
        setAnnouncements((prev) =>
          prev.map((ann) =>
            Number(ann.id) === Number(announcementId)
              ? {
                  ...ann,
                  reaction_counts: res.data.reaction_counts || {},
                  total_reactions: res.data.total_reactions ?? 0,
                  user_reaction: res.data.user_reaction ?? null,
                  reactors: res.data.reactors || [],
                }
              : ann
          )
        );
      }
    } catch (err) {
      console.error('Reaction error:', err);
      addNotification({ type: 'error', message: 'Could not update reaction.' });
    }
  };

  const handleAddComment = async (e, announcementId) => {
    e.preventDefault();
    const text = (commentInputs[announcementId] || '').trim();
    if (!text || !user?.id) return;

    setCommentSubmitting((prev) => ({ ...prev, [announcementId]: true }));
    try {
      const res = await axios.post(`${API_BASE}/announcements.php`, {
        action: 'add_comment',
        announcement_id: announcementId,
        user_id: user.id,
        comment: text,
      });
      if (res.data.status === 'success' && res.data.comment) {
        setCommentInputs((prev) => ({ ...prev, [announcementId]: '' }));
        setExpandedComments((prev) => ({ ...prev, [announcementId]: true }));
        setAnnouncements((prev) =>
          prev.map((ann) =>
            Number(ann.id) === Number(announcementId)
              ? { ...ann, comments: [...(ann.comments || []), res.data.comment] }
              : ann
          )
        );
      } else {
        showBanner('error', res.data.message || 'Failed to post comment.');
      }
    } catch (err) {
      console.error('Comment error:', err);
      showBanner('error', 'Failed to post comment.');
    } finally {
      setCommentSubmitting((prev) => ({ ...prev, [announcementId]: false }));
    }
  };

  const handleDeleteComment = async (announcementId, commentId) => {
    try {
      const res = await axios.post(`${API_BASE}/announcements.php`, {
        action: 'delete_comment',
        comment_id: commentId,
        user_id: user.id,
      });
      if (res.data.status === 'success') {
        setAnnouncements((prev) =>
          prev.map((ann) =>
            Number(ann.id) === Number(announcementId)
              ? {
                  ...ann,
                  comments: (ann.comments || []).filter((c) => Number(c.id) !== Number(commentId)),
                }
              : ann
          )
        );
      }
    } catch (err) {
      console.error('Delete comment error:', err);
    }
  };

  const pinnedAnnouncements = useMemo(
    () => announcements.filter((a) => Number(a.is_pinned) === 1),
    [announcements]
  );

  const mediaCount = useMemo(
    () => announcements.filter((a) => Boolean(a.image_path)).length,
    [announcements]
  );

  const stats = useMemo(() => {
    const totalReactions = announcements.reduce((sum, a) => sum + Number(a.total_reactions || 0), 0);
    const totalComments = announcements.reduce((sum, a) => sum + (a.comments?.length || 0), 0);
    return {
      total: announcements.length,
      pinned: pinnedAnnouncements.length,
      reactions: totalReactions,
      comments: totalComments,
    };
  }, [announcements, pinnedAnnouncements.length]);

  const filteredAnnouncements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = announcements.filter((ann) => {
      if (filterMode === 'pinned' && Number(ann.is_pinned) !== 1) return false;
      if (filterMode === 'media' && !ann.image_path) return false;
      if (!q) return true;
      return (
        (ann.title || '').toLowerCase().includes(q) ||
        (ann.description || '').toLowerCase().includes(q) ||
        (ann.author_name || '').toLowerCase().includes(q)
      );
    });

    if (sortMode === 'engaged') {
      return [...list].sort((a, b) => {
        const scoreA = Number(a.total_reactions || 0) + (a.comments?.length || 0) * 2;
        const scoreB = Number(b.total_reactions || 0) + (b.comments?.length || 0) * 2;
        if (scoreB !== scoreA) return scoreB - scoreA;
        return new Date(b.created_at || 0) - new Date(a.created_at || 0);
      });
    }

    return list;
  }, [announcements, searchQuery, filterMode, sortMode]);

  const hasActiveFilters = Boolean(searchQuery.trim()) || filterMode !== 'all';

  return (
    <div className="announcements-page">
      {/* Top Command Toolbar */}
      <header className="ann-toolbar">
        <div className="ann-toolbar-left">
          <div className="ann-hero-badge-icon">
            <Megaphone size={24} />
          </div>
          <div className="ann-title-group">
            <div className="ann-eyebrow-row">
              <span className="ann-eyebrow-pill">
                <Sparkles size={12} />
                <span>Company Broadcasts</span>
              </span>
              <span className="ann-live-count">
                {stats.total} {stats.total === 1 ? 'post' : 'posts'}
              </span>
            </div>
            <h1 className="ann-page-title">Announcements</h1>
            <p className="ann-page-subtitle">
              {isAdmin
                ? 'Share official updates, notices, and attachments. Publishing notifies every active employee.'
                : 'Stay up to date with official notices from administration. React and join the conversation.'}
            </p>
          </div>
        </div>

        <div className="ann-toolbar-right">
          {isAdmin && (
            <button type="button" className="ann-create-btn" onClick={openCreateModal}>
              <Plus size={18} />
              <span>Post Announcement</span>
            </button>
          )}
        </div>
      </header>

      {/* Filter & Search Bar */}
      <section className="ann-controls-bar" aria-label="Announcement filters">
        <div className="ann-search-box">
          <Search size={16} className="ann-search-icon" />
          <input
            type="text"
            placeholder="Search announcements by title, content, or author..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="ann-search-clear"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="ann-controls-right">
          <div className="ann-filter-pills" role="tablist" aria-label="Filter announcements">
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'all'}
              className={`ann-filter-pill ${filterMode === 'all' ? 'active' : ''}`}
              onClick={() => setFilterMode('all')}
            >
              <span>All</span>
              <span className="ann-pill-count">{announcements.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'pinned'}
              className={`ann-filter-pill ${filterMode === 'pinned' ? 'active' : ''}`}
              onClick={() => setFilterMode('pinned')}
            >
              <Pin size={12} />
              <span>Pinned</span>
              <span className="ann-pill-count">{pinnedAnnouncements.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'media'}
              className={`ann-filter-pill ${filterMode === 'media' ? 'active' : ''}`}
              onClick={() => setFilterMode('media')}
            >
              <ImageIcon size={12} />
              <span>With Photos</span>
              <span className="ann-pill-count">{mediaCount}</span>
            </button>
          </div>

          <div className="ann-sort-box">
            <SlidersHorizontal size={14} />
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value)}
              aria-label="Sort announcements"
            >
              <option value="newest">Newest First</option>
              <option value="engaged">Most Engaged</option>
            </select>
          </div>
        </div>
      </section>

      {feedbackBanner && (
        <div className={`ann-feedback-banner ${feedbackBanner.type}`}>
          {feedbackBanner.type === 'success' ? (
            <CheckCircle2 size={18} />
          ) : feedbackBanner.type === 'warning' ? (
            <AlertTriangle size={18} />
          ) : (
            <AlertCircle size={18} />
          )}
          <span className="ann-feedback-text">{feedbackBanner.message}</span>
          <button
            type="button"
            className="ann-feedback-close"
            onClick={() => setFeedbackBanner(null)}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Main Two-Column Workspace */}
      <div className="ann-workspace">
        <main className="ann-feed-column">
          {loading ? (
            <div className="ann-skeleton-stack" aria-busy="true" aria-label="Loading announcements">
              {[1, 2].map((item) => (
                <div key={item} className="ann-skeleton-card">
                  <div className="ann-skeleton-head">
                    <div className="ann-skeleton-avatar" />
                    <div className="ann-skeleton-lines">
                      <div className="ann-skeleton-line short" />
                      <div className="ann-skeleton-line tiny" />
                    </div>
                  </div>
                  <div className="ann-skeleton-line title" />
                  <div className="ann-skeleton-line" />
                  <div className="ann-skeleton-line medium" />
                </div>
              ))}
            </div>
          ) : filteredAnnouncements.length === 0 ? (
            <div className="ann-empty-state">
              <div className="ann-empty-emblem">
                <Megaphone size={30} />
              </div>
              <h3>{hasActiveFilters ? 'No matching announcements' : 'No announcements yet'}</h3>
              <p>
                {hasActiveFilters
                  ? 'No posts matched your current search or filter selection.'
                  : isAdmin
                    ? 'Keep your team aligned—publish your first company announcement with optional images and pinned priority.'
                    : 'Check back soon. Official updates from administrators will appear here.'}
              </p>
              <div className="ann-empty-actions">
                {hasActiveFilters ? (
                  <button
                    type="button"
                    className="ann-empty-secondary-btn"
                    onClick={() => {
                      setSearchQuery('');
                      setFilterMode('all');
                    }}
                  >
                    Reset Filters
                  </button>
                ) : (
                  isAdmin && (
                    <button type="button" className="ann-create-btn" onClick={openCreateModal}>
                      <Plus size={18} />
                      <span>Create First Announcement</span>
                    </button>
                  )
                )}
              </div>
            </div>
          ) : (
            <div className="announcements-feed">
              {filteredAnnouncements.map((ann) => {
                const comments = ann.comments || [];
                const isExpanded = Boolean(expandedComments[ann.id]);
                const visibleComments = isExpanded ? comments : comments.slice(-2);
                const reactionCounts = ann.reaction_counts || {};
                const imageSrc = getAnnouncementImageSrc(ann);
                const authorPic = ann.author_picture ? resolveMediaSrc(ann.author_picture) : null;
                const isPinned = Number(ann.is_pinned) === 1;

                return (
                  <article
                    key={ann.id}
                    id={`ann-card-${ann.id}`}
                    className={`announcement-card ${isPinned ? 'is-pinned' : ''}`}
                  >
                    <div className="ann-card-header">
                      <div className="ann-author-block">
                        <div className="ann-avatar">
                          {authorPic ? (
                            <img src={authorPic} alt={ann.author_name || 'Admin'} />
                          ) : (
                            <span>{(ann.author_name || 'A').charAt(0).toUpperCase()}</span>
                          )}
                        </div>
                        <div className="ann-author-info">
                          <div className="ann-author-meta">
                            <strong>{ann.author_name || 'Administrator'}</strong>
                            <span className="ann-role-tag">Admin</span>
                            {isPinned && (
                              <span className="ann-pinned-tag">
                                <Pin size={11} /> Pinned
                              </span>
                            )}
                            {isAdmin && (Number(ann.email_sent_count) > 0 || ann.email_sent_at) && (
                              <span
                                className="ann-emailed-tag"
                                title={
                                  ann.email_sent_at
                                    ? `Last emailed to ${ann.email_sent_count || 0} recipient(s) on ${formatDateTime(ann.email_sent_at)}`
                                    : `Emailed to ${ann.email_sent_count || 0} recipient(s)`
                                }
                              >
                                <MailCheck size={11} />
                                Emailed ({ann.email_sent_count || 0})
                              </span>
                            )}
                          </div>
                          <span className="ann-timestamp" title={formatDateTime(ann.created_at)}>
                            {formatRelativeTime(ann.created_at)} • {formatDateTime(ann.created_at)}
                          </span>
                        </div>
                      </div>

                      {isAdmin && (
                        <div className="ann-admin-controls">
                          <button
                            type="button"
                            className="ann-icon-btn email"
                            onClick={() => openSendEmailModal(ann)}
                            title="Send announcement to employees' email"
                          >
                            <Mail size={15} />
                          </button>
                          <button
                            type="button"
                            className={`ann-icon-btn ${isPinned ? 'is-active' : ''}`}
                            onClick={() => handleTogglePin(ann)}
                            title={isPinned ? 'Unpin announcement' : 'Pin announcement'}
                          >
                            {isPinned ? <PinOff size={15} /> : <Pin size={15} />}
                          </button>
                          <button
                            type="button"
                            className="ann-icon-btn"
                            onClick={() => openEditModal(ann)}
                            title="Edit announcement"
                          >
                            <Edit3 size={15} />
                          </button>
                          <button
                            type="button"
                            className="ann-icon-btn danger"
                            onClick={() => setDeleteTarget(ann)}
                            title="Delete announcement"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="ann-card-body">
                      <div className="ann-text-content">
                        <h2 className="ann-title">{ann.title}</h2>
                        <p className="ann-description">{ann.description}</p>
                      </div>

                      {imageSrc && (
                        <button
                          type="button"
                          className="ann-image-wrapper"
                          onClick={() => setLightboxImage(imageSrc)}
                          title="Click to view full image"
                        >
                          <img src={imageSrc} alt={ann.title} loading="lazy" />
                          <span className="ann-image-view-pill">
                            <Maximize2 size={13} />
                            <span>View Full Image</span>
                          </span>
                        </button>
                      )}
                    </div>

                    {/* Reactions Bar */}
                    <div className="ann-reactions-bar">
                      <div className="ann-reaction-buttons">
                        {REACTIONS.map((r) => {
                          const count = Number(reactionCounts[r.type] || 0);
                          const isSelected = ann.user_reaction === r.type;
                          return (
                            <button
                              key={r.type}
                              type="button"
                              className={`ann-reaction-btn ${isSelected ? 'selected' : ''}`}
                              onClick={() => handleToggleReaction(ann.id, r.type)}
                              title={r.label}
                            >
                              <span className="ann-reaction-emoji">{r.emoji}</span>
                              <span className="ann-reaction-label">{r.label}</span>
                              {count > 0 && <span className="ann-reaction-count">{count}</span>}
                            </button>
                          );
                        })}
                      </div>

                      <div className="ann-stats-summary">
                        <span>
                          {ann.total_reactions || 0} reaction{(ann.total_reactions || 0) === 1 ? '' : 's'}
                        </span>
                        <span className="ann-dot">•</span>
                        <button
                          type="button"
                          className="ann-comments-toggle-link"
                          onClick={() =>
                            setExpandedComments((prev) => ({ ...prev, [ann.id]: !prev[ann.id] }))
                          }
                        >
                          <MessageCircle size={14} />
                          <span>
                            {comments.length} comment{comments.length === 1 ? '' : 's'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Comments Section */}
                    <div className="ann-comments-section">
                      {comments.length > 2 && !isExpanded && (
                        <button
                          type="button"
                          className="ann-view-all-comments"
                          onClick={() => setExpandedComments((prev) => ({ ...prev, [ann.id]: true }))}
                        >
                          View all {comments.length} comments
                        </button>
                      )}

                      {visibleComments.length > 0 && (
                        <div className="ann-comments-list">
                          {visibleComments.map((c) => {
                            const cAvatar = c.commenter_picture ? resolveMediaSrc(c.commenter_picture) : null;
                            const canDeleteComment = isAdmin || Number(c.user_id) === Number(user?.id);
                            return (
                              <div key={c.id} className="ann-comment-item">
                                <div className="ann-comment-avatar">
                                  {cAvatar ? (
                                    <img src={cAvatar} alt={c.commenter_name || 'User'} />
                                  ) : (
                                    <span>{(c.commenter_name || 'U').charAt(0).toUpperCase()}</span>
                                  )}
                                </div>
                                <div className="ann-comment-bubble">
                                  <div className="ann-comment-top">
                                    <div className="ann-comment-author">
                                      <strong>{c.commenter_name || 'Employee'}</strong>
                                      {c.commenter_role === 'admin' && (
                                        <span className="ann-role-tag small">Admin</span>
                                      )}
                                      <span className="ann-comment-time">{formatDateTime(c.created_at)}</span>
                                    </div>
                                    {canDeleteComment && (
                                      <button
                                        type="button"
                                        className="ann-comment-delete"
                                        onClick={() => handleDeleteComment(ann.id, c.id)}
                                        title="Delete comment"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    )}
                                  </div>
                                  <p className="ann-comment-text">{c.comment}</p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <form className="ann-comment-form" onSubmit={(e) => handleAddComment(e, ann.id)}>
                        <div className="ann-comment-user-avatar">
                          {currentUserPic ? (
                            <img src={currentUserPic} alt={user?.full_name || 'You'} />
                          ) : (
                            <span>{(user?.full_name || 'U').charAt(0).toUpperCase()}</span>
                          )}
                        </div>
                        <input
                          type="text"
                          placeholder="Write a comment..."
                          value={commentInputs[ann.id] || ''}
                          onChange={(e) =>
                            setCommentInputs((prev) => ({ ...prev, [ann.id]: e.target.value }))
                          }
                          disabled={Boolean(commentSubmitting[ann.id])}
                        />
                        <button
                          type="submit"
                          disabled={Boolean(commentSubmitting[ann.id]) || !(commentInputs[ann.id] || '').trim()}
                          title="Post comment"
                        >
                          <Send size={15} />
                        </button>
                      </form>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </main>

        {/* Right Overview Rail */}
        <aside className="ann-sidebar-rail" aria-label="Announcements overview">
          <div className="ann-rail-card">
            <h3 className="ann-rail-title">Feed Overview</h3>
            <div className="ann-stats-grid">
              <div className="ann-stat-tile">
                <span className="ann-stat-value">{stats.total}</span>
                <span className="ann-stat-label">Total Posts</span>
              </div>
              <div className="ann-stat-tile is-amber">
                <span className="ann-stat-value">{stats.pinned}</span>
                <span className="ann-stat-label">Pinned</span>
              </div>
              <div className="ann-stat-tile is-blue">
                <span className="ann-stat-value">{stats.reactions}</span>
                <span className="ann-stat-label">Reactions</span>
              </div>
              <div className="ann-stat-tile is-emerald">
                <span className="ann-stat-value">{stats.comments}</span>
                <span className="ann-stat-label">Comments</span>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Admin Create / Edit Announcement Modal */}
      {isAdmin && showComposerModal && (
        <div className="ann-modal-overlay" onClick={(e) => e.target === e.currentTarget && closeComposerModal()}>
          <div className="ann-modal" role="dialog" aria-modal="true">
            <div className="ann-modal-header">
              <div className="ann-modal-title-group">
                <div className="ann-modal-icon">
                  <Megaphone size={18} />
                </div>
                <div>
                  <h3>{editingAnnouncement ? 'Edit Announcement' : 'New Announcement'}</h3>
                  <p>
                    {editingAnnouncement
                      ? 'Update the announcement title, message, or attachment.'
                      : 'Publish an update to notify all active employees.'}
                  </p>
                </div>
              </div>
              <button type="button" className="ann-modal-close" onClick={closeComposerModal} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            <form className="ann-modal-form" onSubmit={handleSaveAnnouncement}>
              {modalError && (
                <div className="ann-feedback-banner error">
                  <AlertCircle size={18} />
                  <span>{modalError}</span>
                </div>
              )}
              <div className="ann-form-field">
                <label htmlFor="ann-title-input">Title</label>
                <input
                  id="ann-title-input"
                  type="text"
                  placeholder="Enter announcement title..."
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  required
                />
              </div>

              <div className="ann-form-field">
                <label htmlFor="ann-desc-input">Description</label>
                <textarea
                  id="ann-desc-input"
                  rows={5}
                  placeholder="Write the full announcement details for all employees..."
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  required
                />
              </div>

              <div className="ann-form-field">
                <label>Picture (Optional)</label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  style={{ display: 'none' }}
                  onChange={handleImagePick}
                />
                {formImagePreview ? (
                  <div className="ann-upload-preview">
                    <img src={formImagePreview} alt="Announcement preview" />
                    <div className="ann-upload-preview-actions">
                      <button type="button" onClick={() => fileInputRef.current?.click()}>
                        Change Picture
                      </button>
                      <button type="button" className="remove" onClick={clearSelectedImage}>
                        Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="ann-upload-dropzone"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImageIcon size={22} />
                    <span>Click to upload picture (JPG, PNG, GIF, WEBP • max 5 MB)</span>
                  </button>
                )}
              </div>

              <label className="ann-pin-checkbox">
                <input
                  type="checkbox"
                  checked={formPinned}
                  onChange={(e) => setFormPinned(e.target.checked)}
                />
                <span>Pin this announcement to the top</span>
              </label>

              {/* Email Delivery Section */}
              <div className={`ann-email-box ${formSendEmail ? 'is-enabled' : ''}`}>
                <label className="ann-email-toggle">
                  <input
                    type="checkbox"
                    checked={formSendEmail}
                    onChange={(e) => setFormSendEmail(e.target.checked)}
                    disabled={submitting}
                  />
                  <Mail size={16} className="ann-email-toggle-icon" />
                  <div className="ann-email-toggle-copy">
                    <span className="ann-email-toggle-title">
                      {editingAnnouncement
                        ? "Also send updated announcement to employees' email"
                        : "Send directly to employees' email"}
                    </span>
                    <span className="ann-email-toggle-sub">
                      {formSendEmail
                        ? 'Delivers a formatted announcement email and saves a copy in Sent Emails.'
                        : 'Only posts to the announcements feed and in-app notification bell.'}
                    </span>
                  </div>
                </label>

                {formSendEmail && (
                  <AnnouncementEmailOptions
                    senderEmails={senderEmails}
                    fromEmail={formFromEmail}
                    onFromEmailChange={setFormFromEmail}
                    categoryPreset={formCategoryPreset}
                    onCategoryPresetChange={setFormCategoryPreset}
                    customCategory={formCustomCategory}
                    onCustomCategoryChange={setFormCustomCategory}
                    sendScope={formSendScope}
                    onSendScopeChange={setFormSendScope}
                    activeEmployees={activeEmployees}
                    registeredEmployees={registeredEmployees}
                    unregisteredEmployees={unregisteredEmployees}
                    selectedIds={formSelectedIds}
                    onToggleEmployee={toggleFormEmployee}
                    onSelectAllRegistered={() =>
                      setFormSelectedIds(registeredEmployees.map((emp) => emp.id))
                    }
                    onClearSelected={() => setFormSelectedIds([])}
                    hasImage={Boolean(formImagePreview)}
                    disabled={submitting}
                  />
                )}
              </div>

              <div className="ann-modal-footer">
                <button type="button" className="ann-cancel-btn" onClick={closeComposerModal} disabled={submitting}>
                  Cancel
                </button>
                <button type="submit" className="ann-submit-btn" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2 size={15} className="ann-spin" />
                      <span>
                        {formSendEmail
                          ? (editingAnnouncement ? 'Saving & Emailing...' : 'Publishing & Emailing...')
                          : (editingAnnouncement ? 'Saving...' : 'Publishing...')}
                      </span>
                    </>
                  ) : (
                    <span>
                      {editingAnnouncement
                        ? (formSendEmail ? 'Save & Email Employees' : 'Save Changes')
                        : (formSendEmail ? 'Publish & Email Employees' : 'Publish & Notify All')}
                    </span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Send Existing Announcement via Email Modal */}
      {isAdmin && emailTarget && (
        <div className="ann-modal-overlay" onClick={(e) => e.target === e.currentTarget && closeSendEmailModal()}>
          <div className="ann-modal" role="dialog" aria-modal="true">
            <div className="ann-modal-header">
              <div className="ann-modal-title-group">
                <div className="ann-modal-icon email">
                  <Mail size={18} />
                </div>
                <div>
                  <h3>Send Announcement to Email</h3>
                  <p>Deliver this announcement directly to employees&apos; email inboxes.</p>
                </div>
              </div>
              <button
                type="button"
                className="ann-modal-close"
                onClick={closeSendEmailModal}
                disabled={sendModalSubmitting}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <form className="ann-modal-form" onSubmit={handleSendExistingEmail}>
              {sendModalError && (
                <div className="ann-feedback-banner error">
                  <AlertCircle size={18} />
                  <span>{sendModalError}</span>
                </div>
              )}

              <div className="ann-send-preview-card">
                <div className="ann-send-preview-top">
                  <strong>{emailTarget.title}</strong>
                  {emailTarget.email_sent_at && (
                    <span className="ann-emailed-tag">
                      <MailCheck size={11} />
                      Previously emailed ({emailTarget.email_sent_count || 0}) • {formatDateTime(emailTarget.email_sent_at)}
                    </span>
                  )}
                </div>
                <p>{emailTarget.description}</p>
              </div>

              <AnnouncementEmailOptions
                senderEmails={senderEmails}
                fromEmail={sendModalFromEmail}
                onFromEmailChange={setSendModalFromEmail}
                categoryPreset={sendModalCategoryPreset}
                onCategoryPresetChange={setSendModalCategoryPreset}
                customCategory={sendModalCustomCategory}
                onCustomCategoryChange={setSendModalCustomCategory}
                sendScope={sendModalScope}
                onSendScopeChange={setSendModalScope}
                activeEmployees={activeEmployees}
                registeredEmployees={registeredEmployees}
                unregisteredEmployees={unregisteredEmployees}
                selectedIds={sendModalSelectedIds}
                onToggleEmployee={toggleSendModalEmployee}
                onSelectAllRegistered={() =>
                  setSendModalSelectedIds(registeredEmployees.map((emp) => emp.id))
                }
                onClearSelected={() => setSendModalSelectedIds([])}
                hasImage={Boolean(emailTarget.image_path)}
                disabled={sendModalSubmitting}
              />

              <div className="ann-modal-footer">
                <button
                  type="button"
                  className="ann-cancel-btn"
                  onClick={closeSendEmailModal}
                  disabled={sendModalSubmitting}
                >
                  Cancel
                </button>
                <button type="submit" className="ann-submit-btn email" disabled={sendModalSubmitting}>
                  {sendModalSubmitting ? (
                    <>
                      <Loader2 size={15} className="ann-spin" />
                      <span>Sending Emails...</span>
                    </>
                  ) : (
                    <>
                      <Send size={15} />
                      <span>
                        {sendModalScope === 'all'
                          ? `Send Email to All (${registeredEmployees.length})`
                          : `Send Email (${sendModalSelectedIds.length})`}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {isAdmin && deleteTarget && (
        <div className="ann-modal-overlay" onClick={(e) => e.target === e.currentTarget && setDeleteTarget(null)}>
          <div className="ann-modal ann-confirm-modal" role="dialog" aria-modal="true">
            <h3>Delete Announcement?</h3>
            <p>
              Are you sure you want to delete <strong>&ldquo;{deleteTarget.title}&rdquo;</strong>? All comments and reactions on this post will also be removed.
            </p>
            <div className="ann-modal-footer">
              <button type="button" className="ann-cancel-btn" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button type="button" className="ann-danger-btn" onClick={handleDeleteAnnouncement}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox */}
      {lightboxImage && (
        <div className="ann-lightbox-overlay" onClick={() => setLightboxImage(null)}>
          <button type="button" className="ann-lightbox-close" onClick={() => setLightboxImage(null)}>
            <X size={24} />
          </button>
          <img src={lightboxImage} alt="Announcement attachment" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
};

export default AnnouncementsPage;
