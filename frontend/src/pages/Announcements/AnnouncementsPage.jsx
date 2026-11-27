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
  Plus,
  Loader2,
  Maximize2,
} from 'lucide-react';
import API_BASE from '../../config/api';
import { useNotification } from '../../context/NotificationContext';
import './AnnouncementsPage.css';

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

  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'pinned'

  // Admin Create/Edit Modal state
  const [showComposerModal, setShowComposerModal] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formPinned, setFormPinned] = useState(false);
  const [formImageFile, setFormImageFile] = useState(null);
  const [formImagePreview, setFormImagePreview] = useState(null);
  const [removeExistingImage, setRemoveExistingImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');
  const fileInputRef = useRef(null);

  // Comments & Lightbox & Delete confirm
  const [commentInputs, setCommentInputs] = useState({});
  const [commentSubmitting, setCommentSubmitting] = useState({});
  const [expandedComments, setExpandedComments] = useState({});
  const [lightboxImage, setLightboxImage] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [feedbackBanner, setFeedbackBanner] = useState(null);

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

  const showBanner = (type, message) => {
    setFeedbackBanner({ type, message });
    setTimeout(() => setFeedbackBanner(null), 4500);
  };

  const openCreateModal = () => {
    setEditingAnnouncement(null);
    setFormTitle('');
    setFormDescription('');
    setFormPinned(false);
    setFormImageFile(null);
    setFormImagePreview(null);
    setRemoveExistingImage(false);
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
    setModalError('');
    setShowComposerModal(true);
  };

  const closeComposerModal = () => {
    if (submitting) return;
    setModalError('');
    setShowComposerModal(false);
    setEditingAnnouncement(null);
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

      const res = await axios.post(`${API_BASE}/announcements.php`, payload);

      if (res.data && typeof res.data === 'object' && res.data.status === 'success') {
        setShowComposerModal(false);
        setEditingAnnouncement(null);
        await fetchAnnouncements();
        window.dispatchEvent(new Event('announcementsUpdated'));
        showBanner('success', res.data.message || 'Announcement saved.');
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
        setAnnouncements(prev =>
          prev.map(ann =>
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

    setCommentSubmitting(prev => ({ ...prev, [announcementId]: true }));
    try {
      const res = await axios.post(`${API_BASE}/announcements.php`, {
        action: 'add_comment',
        announcement_id: announcementId,
        user_id: user.id,
        comment: text,
      });
      if (res.data.status === 'success' && res.data.comment) {
        setCommentInputs(prev => ({ ...prev, [announcementId]: '' }));
        setExpandedComments(prev => ({ ...prev, [announcementId]: true }));
        setAnnouncements(prev =>
          prev.map(ann =>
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
      setCommentSubmitting(prev => ({ ...prev, [announcementId]: false }));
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
        setAnnouncements(prev =>
          prev.map(ann =>
            Number(ann.id) === Number(announcementId)
              ? {
                  ...ann,
                  comments: (ann.comments || []).filter(c => Number(c.id) !== Number(commentId)),
                }
              : ann
          )
        );
      }
    } catch (err) {
      console.error('Delete comment error:', err);
    }
  };

  const filteredAnnouncements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return announcements.filter(ann => {
      if (filterMode === 'pinned' && Number(ann.is_pinned) !== 1) return false;
      if (!q) return true;
      return (
        (ann.title || '').toLowerCase().includes(q) ||
        (ann.description || '').toLowerCase().includes(q) ||
        (ann.author_name || '').toLowerCase().includes(q)
      );
    });
  }, [announcements, searchQuery, filterMode]);

  const pinnedCount = useMemo(
    () => announcements.filter(a => Number(a.is_pinned) === 1).length,
    [announcements]
  );

  return (
    <div className="announcements-page">
      {/* Header Toolbar */}
      <div className="announcements-hero glass">
        <div className="announcements-hero-left">
          <div className="announcements-hero-icon">
            <Megaphone size={24} />
          </div>
          <div>
            <h2>Global Announcements</h2>
            <p>
              {isAdmin
                ? 'Broadcast company-wide updates, images, and notices. Posting notifies every employee.'
                : 'Official company-wide updates from administration. React and share your thoughts below.'}
            </p>
          </div>
        </div>

        <div className="announcements-hero-actions">
          <div className="ann-search-box">
            <Search size={16} />
            <input
              type="text"
              placeholder="Search announcements..."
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

          <div className="ann-filter-pills">
            <button
              type="button"
              className={`ann-filter-pill ${filterMode === 'all' ? 'active' : ''}`}
              onClick={() => setFilterMode('all')}
            >
              All ({announcements.length})
            </button>
            <button
              type="button"
              className={`ann-filter-pill ${filterMode === 'pinned' ? 'active' : ''}`}
              onClick={() => setFilterMode('pinned')}
            >
              Pinned ({pinnedCount})
            </button>
          </div>

          {isAdmin && (
            <button type="button" className="ann-create-btn" onClick={openCreateModal}>
              <Plus size={18} />
              <span>Post Announcement</span>
            </button>
          )}
        </div>
      </div>

      {feedbackBanner && (
        <div className={`ann-feedback-banner ${feedbackBanner.type}`}>
          {feedbackBanner.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          <span>{feedbackBanner.message}</span>
        </div>
      )}

      {/* Feed */}
      {loading ? (
        <div className="ann-empty-state glass">
          <Loader2 size={28} className="ann-spin" />
          <p>Loading global announcements...</p>
        </div>
      ) : filteredAnnouncements.length === 0 ? (
        <div className="ann-empty-state glass">
          <Megaphone size={36} />
          <h3>No announcements found</h3>
          <p>
            {searchQuery || filterMode === 'pinned'
              ? 'Try adjusting your search or filter.'
              : isAdmin
                ? 'Click "Post Announcement" to share your first global update.'
                : 'Check back later for company announcements from administrators.'}
          </p>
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

            return (
              <article key={ann.id} className={`announcement-card glass ${Number(ann.is_pinned) === 1 ? 'is-pinned' : ''}`}>
                <div className="ann-card-header">
                  <div className="ann-author-block">
                    <div className="ann-avatar">
                      {authorPic ? (
                        <img src={authorPic} alt={ann.author_name || 'Admin'} />
                      ) : (
                        <span>{(ann.author_name || 'A').charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                    <div>
                      <div className="ann-author-meta">
                        <strong>{ann.author_name || 'Administrator'}</strong>
                        <span className="ann-role-tag">Admin</span>
                        {Number(ann.is_pinned) === 1 && (
                          <span className="ann-pinned-tag">
                            <Pin size={11} /> Pinned
                          </span>
                        )}
                      </div>
                      <span className="ann-timestamp">{formatDateTime(ann.created_at)}</span>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="ann-admin-controls">
                      <button
                        type="button"
                        className={`ann-icon-btn ${Number(ann.is_pinned) === 1 ? 'is-active' : ''}`}
                        onClick={() => handleTogglePin(ann)}
                        title={Number(ann.is_pinned) === 1 ? 'Unpin announcement' : 'Pin announcement'}
                      >
                        {Number(ann.is_pinned) === 1 ? <PinOff size={16} /> : <Pin size={16} />}
                      </button>
                      <button
                        type="button"
                        className="ann-icon-btn"
                        onClick={() => openEditModal(ann)}
                        title="Edit announcement"
                      >
                        <Edit3 size={16} />
                      </button>
                      <button
                        type="button"
                        className="ann-icon-btn danger"
                        onClick={() => setDeleteTarget(ann)}
                        title="Delete announcement"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  )}
                </div>

                <div className={`ann-card-body ${imageSrc ? 'has-image' : ''}`}>
                  {imageSrc && (
                    <button
                      type="button"
                      className="ann-image-wrapper"
                      onClick={() => setLightboxImage(imageSrc)}
                      title="Click to view full image"
                    >
                      <img src={imageSrc} alt={ann.title} loading="lazy" />
                      <span className="ann-image-view-pill">
                        <Maximize2 size={12} />
                        <span>View</span>
                      </span>
                    </button>
                  )}
                  <div className="ann-text-content">
                    <h3 className="ann-title">{ann.title}</h3>
                    <p className="ann-description">{ann.description}</p>
                  </div>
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
                    <span>{ann.total_reactions || 0} reaction{(ann.total_reactions || 0) === 1 ? '' : 's'}</span>
                    <span>•</span>
                    <button
                      type="button"
                      className="ann-comments-toggle-link"
                      onClick={() =>
                        setExpandedComments(prev => ({ ...prev, [ann.id]: !prev[ann.id] }))
                      }
                    >
                      <MessageCircle size={14} />
                      <span>{comments.length} comment{comments.length === 1 ? '' : 's'}</span>
                    </button>
                  </div>
                </div>

                {/* Comments Section */}
                <div className="ann-comments-section">
                  {comments.length > 2 && !isExpanded && (
                    <button
                      type="button"
                      className="ann-view-all-comments"
                      onClick={() => setExpandedComments(prev => ({ ...prev, [ann.id]: true }))}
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
                    <input
                      type="text"
                      placeholder="Write a comment..."
                      value={commentInputs[ann.id] || ''}
                      onChange={(e) =>
                        setCommentInputs(prev => ({ ...prev, [ann.id]: e.target.value }))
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

      {/* Admin Create / Edit Announcement Modal */}
      {isAdmin && showComposerModal && (
        <div className="ann-modal-overlay" onClick={(e) => e.target === e.currentTarget && closeComposerModal()}>
          <div className="ann-modal glass" role="dialog" aria-modal="true">
            <div className="ann-modal-header">
              <div className="ann-modal-title-group">
                <Megaphone size={20} />
                <h3>{editingAnnouncement ? 'Edit Global Announcement' : 'New Global Announcement'}</h3>
              </div>
              <button type="button" className="ann-modal-close" onClick={closeComposerModal}>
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

              <div className="ann-modal-footer">
                <button type="button" className="ann-cancel-btn" onClick={closeComposerModal} disabled={submitting}>
                  Cancel
                </button>
                <button type="submit" className="ann-submit-btn" disabled={submitting}>
                  {submitting ? 'Publishing...' : (editingAnnouncement ? 'Save Changes' : 'Publish & Notify All')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {isAdmin && deleteTarget && (
        <div className="ann-modal-overlay" onClick={(e) => e.target === e.currentTarget && setDeleteTarget(null)}>
          <div className="ann-modal ann-confirm-modal glass" role="dialog" aria-modal="true">
            <h3>Delete Announcement?</h3>
            <p>
              Are you sure you want to delete <strong>"{deleteTarget.title}"</strong>? All comments and reactions on this post will also be removed.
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
