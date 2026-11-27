import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Megaphone, X, ChevronLeft, ChevronRight, ArrowRight, Clock, Pin } from 'lucide-react';
import axios from 'axios';
import API_BASE from '../config/api';
import './AnnouncementPopup.css';

const formatRemaining = (seconds) => {
  const secs = Number(seconds || 0);
  if (secs <= 0) return 'Expiring soon';
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  if (days >= 1) return `${days}d ${hours}h left`;
  if (hours >= 1) return `${hours}h left`;
  const mins = Math.max(1, Math.floor(secs / 60));
  return `${mins}m left`;
};

const AnnouncementPopup = () => {
  const navigate = useNavigate();
  const [recentAnnouncements, setRecentAnnouncements] = useState([]);
  const [isVisible, setIsVisible] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const dismissedIdsRef = useRef(new Set());

  const fetchRecentAnnouncements = useCallback(async () => {
    const user = localStorage.getItem('user');
    if (!user) return;
    try {
      const res = await axios.get(`${API_BASE}/announcements.php`, {
        params: { action: 'recent' },
      });
      if (res.data?.status === 'success') {
        const items = Array.isArray(res.data.data) ? res.data.data : [];
        setRecentAnnouncements(items);

        if (items.length === 0) {
          setIsVisible(false);
          return;
        }

        // Pop up if there is at least one active 3-day announcement not yet closed in this page load
        const hasUndismissed = items.some((item) => !dismissedIdsRef.current.has(String(item.id)));
        if (hasUndismissed) {
          setActiveIndex(0);
          setIsVisible(true);
        }
      }
    } catch (err) {
      console.error('Failed to load recent announcements popup:', err);
    }
  }, []);

  useEffect(() => {
    fetchRecentAnnouncements();
    const interval = setInterval(fetchRecentAnnouncements, 30000);

    const handleRefresh = () => {
      // When a new announcement is posted/updated, clear dismissal for new ones and re-fetch
      fetchRecentAnnouncements();
    };
    const handleUserUpdated = () => {
      dismissedIdsRef.current.clear();
      fetchRecentAnnouncements();
    };

    window.addEventListener('announcementsUpdated', handleRefresh);
    window.addEventListener('userUpdated', handleUserUpdated);
    return () => {
      clearInterval(interval);
      window.removeEventListener('announcementsUpdated', handleRefresh);
      window.removeEventListener('userUpdated', handleUserUpdated);
    };
  }, [fetchRecentAnnouncements]);

  const handleClose = () => {
    recentAnnouncements.forEach((item) => dismissedIdsRef.current.add(String(item.id)));
    setIsVisible(false);
  };

  const handleViewAll = () => {
    handleClose();
    navigate('/announcements');
  };

  if (!isVisible || recentAnnouncements.length === 0) {
    return null;
  }

  const safeIndex = activeIndex >= recentAnnouncements.length ? 0 : activeIndex;
  const current = recentAnnouncements[safeIndex];
  const imageUrl = current?.image_path
    ? `${API_BASE}/announcements.php?action=image&id=${current.id}&v=${encodeURIComponent(current.image_path)}`
    : null;

  return (
    <div className="ann-popup-overlay" onClick={(e) => e.target === e.currentTarget && handleClose()}>
      <div className="ann-popup-card glass" role="dialog" aria-modal="true" aria-labelledby="ann-popup-title">
        <div className="ann-popup-header">
          <div className="ann-popup-badge-group">
            <span className="ann-popup-badge">
              <Megaphone size={14} />
              <span>Announcement</span>
            </span>
            {Number(current.is_pinned) === 1 && (
              <span className="ann-popup-pin">
                <Pin size={11} /> Pinned
              </span>
            )}
            <span className="ann-popup-ttl">
              <Clock size={12} /> {formatRemaining(current.seconds_remaining)}
            </span>
          </div>
          <button type="button" className="ann-popup-close" onClick={handleClose} aria-label="Close announcement popup">
            <X size={18} />
          </button>
        </div>

        <div className={`ann-popup-body ${imageUrl ? 'has-image' : ''}`}>
          {imageUrl && (
            <div className="ann-popup-image" onClick={handleViewAll} title="View in Announcements">
              <img src={imageUrl} alt={current.title} />
            </div>
          )}
          <div className="ann-popup-content">
            <h3 id="ann-popup-title">{current.title}</h3>
            <p className="ann-popup-meta">
              Posted by <strong>{current.author_name || 'Administrator'}</strong> •{' '}
              {new Date(String(current.created_at).replace(' ', 'T')).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
                hour12: true,
              })}
            </p>
            <p className="ann-popup-desc">{current.description}</p>
          </div>
        </div>

        <div className="ann-popup-footer">
          {recentAnnouncements.length > 1 ? (
            <div className="ann-popup-pager">
              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev - 1 + recentAnnouncements.length) % recentAnnouncements.length)}
                aria-label="Previous announcement"
              >
                <ChevronLeft size={16} />
              </button>
              <span>
                {safeIndex + 1} / {recentAnnouncements.length}
              </span>
              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev + 1) % recentAnnouncements.length)}
                aria-label="Next announcement"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          ) : (
            <span className="ann-popup-note">Visible for 3 days after posting</span>
          )}

          <div className="ann-popup-actions">
            <button type="button" className="ann-popup-dismiss" onClick={handleClose}>
              Dismiss
            </button>
            <button type="button" className="ann-popup-view" onClick={handleViewAll}>
              <span>View & React</span>
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AnnouncementPopup;
