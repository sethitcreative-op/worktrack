import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Check,
  X,
  Calendar as CalendarIcon,
  Globe,
  User,
  LogOut,
  ChevronDown,
  Sun,
  Moon,
  Mail,
  Search,
  LayoutDashboard,
  Clock,
  MessageSquare,
  Users,
  FileText,
  ClipboardCheck,
  Trash2,
  Briefcase,
  Shield,
  CornerDownLeft,
  Megaphone,
} from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import { useTheme } from '../../context/ThemeContext';
import './Header.css';
import API_BASE from '../../config/api';

const ROUTE_META = {
  '/dashboard': { title: 'Operations Dashboard', section: 'Overview', icon: LayoutDashboard },
  '/dtr': { title: 'Daily Time Record', section: 'Attendance', icon: Clock },
  '/fixed-dtr': { title: 'Daily Time Record', section: 'Attendance', icon: Clock },
  '/admin-dtr': { title: 'Admin DTR Management', section: 'Attendance', icon: Clock },
  '/calendar': { title: 'Calendar & Schedule', section: 'Scheduling', icon: CalendarIcon },
  '/calendar/requests': { title: 'Approval Requests', section: 'Scheduling', icon: ClipboardCheck },
  '/calendar/my-requests': { title: 'My Requests', section: 'Scheduling', icon: ClipboardCheck },
  '/calendar/tracker': { title: 'Schedule Tracker', section: 'Scheduling', icon: FileText },
  '/employees': { title: 'Employee Management', section: 'Directory', icon: Users },
  '/profile': { title: 'My Profile', section: 'Account', icon: User },
  '/logs': { title: 'System Logs', section: 'Monitoring', icon: FileText },
  '/leave-tracker': { title: 'Leave Tracker', section: 'Time Off', icon: Briefcase },
  '/leave-management': { title: 'Leave Management', section: 'Time Off', icon: Briefcase },
  '/chat': { title: 'Messages', section: 'Team Chat', icon: MessageSquare },
  '/recycle-bin': { title: 'Recycle Bin', section: 'Archive', icon: Trash2 },
  '/sent-emails': { title: 'Sent Email Directory', section: 'Communications', icon: Mail },
  '/announcements': { title: 'Global Announcements', section: 'Communications', icon: Megaphone },
};

const resolveAvatarSrc = (picture) => {
  if (!picture) return null;
  if (picture.startsWith('http') || picture.startsWith('data:image')) return picture;
  if (picture.startsWith('img/')) return `/${picture}`;
  return `${API_BASE.replace('/api', '')}/${picture}`;
};

const Header = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [showDropdown, setShowDropdown] = useState(false);
  const [showProfileDropdown, setShowProfileDropdown] = useState(false);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [avatarError, setAvatarError] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [notifTab, setNotifTab] = useState('notifications'); // 'notifications' | 'announcements'
  const [recentAnnouncements, setRecentAnnouncements] = useState([]);
  const { notifications, unreadCount, markAllAsRead } = useNotification();
  const { theme, toggleTheme } = useTheme();
  const dropdownRef = useRef(null);
  const profileDropdownRef = useRef(null);
  const searchContainerRef = useRef(null);
  const searchInputRef = useRef(null);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const [userState, setUserState] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('user'));
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const handleUserUpdate = () => {
      try {
        setUserState(JSON.parse(localStorage.getItem('user')));
        setAvatarError(false);
      } catch {
        setUserState(null);
      }
    };
    window.addEventListener('userUpdated', handleUserUpdate);
    return () => window.removeEventListener('userUpdated', handleUserUpdate);
  }, []);

  useEffect(() => {
    setAvatarError(false);
  }, [userState?.profile_picture]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    const fetchRecentAnnouncements = async () => {
      if (!localStorage.getItem('user')) return;
      try {
        const res = await fetch(`${API_BASE}/announcements.php?action=recent`);
        const json = await res.json();
        if (active && json.status === 'success') {
          setRecentAnnouncements(Array.isArray(json.data) ? json.data : []);
        }
      } catch (err) {
        console.error('Failed to fetch recent announcements:', err);
      }
    };

    fetchRecentAnnouncements();
    const interval = setInterval(fetchRecentAnnouncements, 30000);
    window.addEventListener('announcementsUpdated', fetchRecentAnnouncements);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('announcementsUpdated', fetchRecentAnnouncements);
    };
  }, []);

  const isAdmin = userState?.role === 'admin';
  const dtrPath = isAdmin
    ? '/admin-dtr'
    : userState?.employee_type === 'Fixed'
      ? '/fixed-dtr'
      : '/dtr';

  const searchableRoutes = useMemo(() => {
    const base = [
      {
        label: isAdmin ? 'Operations Dashboard' : 'My Dashboard',
        description: isAdmin
          ? 'Attendance summary, trends & KPIs'
          : 'Personal shift clock, schedule, hours & leave balance',
        path: '/dashboard',
        category: 'Overview',
        icon: LayoutDashboard,
      },
      {
        label: isAdmin ? 'Admin DTR Management' : 'Daily Time Record',
        description: isAdmin ? 'Manage employee time logs & summaries' : 'Clock in/out & view attendance logs',
        path: dtrPath,
        category: 'Attendance',
        icon: Clock,
      },
      {
        label: 'Calendar & Schedule',
        description: 'View shifts, holidays & scheduled events',
        path: '/calendar',
        category: 'Scheduling',
        icon: CalendarIcon,
      },
      {
        label: 'Messages',
        description: 'Direct team chat & conversations',
        path: '/chat',
        category: 'Communication',
        icon: MessageSquare,
      },
      {
        label: 'Global Announcements',
        description: 'Company-wide announcements, reactions & comments',
        path: '/announcements',
        category: 'Communication',
        icon: Megaphone,
      },
      {
        label: 'My Profile',
        description: 'Personal details, credentials & account info',
        path: '/profile',
        category: 'Account',
        icon: User,
      },
    ];

    if (isAdmin) {
      base.push(
        {
          label: 'Approval Requests',
          description: 'Review pending schedule & change requests',
          path: '/calendar/requests',
          category: 'Scheduling',
          icon: ClipboardCheck,
        },
        {
          label: 'Schedule Tracker',
          description: 'Track approved & pending schedule changes',
          path: '/calendar/tracker',
          category: 'Scheduling',
          icon: FileText,
        },
        {
          label: 'Employee Management',
          description: 'Manage staff accounts, roles & rates',
          path: '/employees',
          category: 'Directory',
          icon: Users,
        },
        {
          label: 'Leave Management',
          description: 'Manage employee leave balances & requests',
          path: '/leave-management',
          category: 'Time Off',
          icon: Briefcase,
        },
        {
          label: 'Sent Email Directory',
          description: 'Browse outbound emails & attachments archive',
          path: '/sent-emails',
          category: 'Communication',
          icon: Mail,
        },
        {
          label: 'System Logs',
          description: 'Audit trail & system activity records',
          path: '/logs',
          category: 'Monitoring',
          icon: Shield,
        },
        {
          label: 'Recycle Bin',
          description: 'Restore or purge archived records',
          path: '/recycle-bin',
          category: 'Archive',
          icon: Trash2,
        }
      );
    } else {
      base.push(
        {
          label: 'My Requests',
          description: 'Track your submitted schedule requests',
          path: '/calendar/my-requests',
          category: 'Scheduling',
          icon: ClipboardCheck,
        },
        {
          label: 'Leave Tracker',
          description: 'View your leave credits & request status',
          path: '/leave-tracker',
          category: 'Time Off',
          icon: Briefcase,
        }
      );
    }

    return base;
  }, [isAdmin, dtrPath]);

  const filteredRoutes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return searchableRoutes;
    return searchableRoutes.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q)
    );
  }, [searchQuery, searchableRoutes]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery, showSearchDropdown]);

  const getUSTime = () => {
    return currentTime.toLocaleString('en-US', {
      timeZone: 'America/New_York',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  };

  const getLocalDate = () => {
    return currentTime.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowDropdown(false);
      }
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(event.target)) {
        setShowProfileDropdown(false);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target)) {
        setShowSearchDropdown(false);
      }
    };

    const handleKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setShowDropdown(false);
        setShowProfileDropdown(false);
        setShowSearchDropdown(true);
        searchInputRef.current?.focus();
      } else if (event.key === 'Escape') {
        setShowDropdown(false);
        setShowProfileDropdown(false);
        setShowSearchDropdown(false);
        searchInputRef.current?.blur();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleNavigateFromSearch = (path) => {
    setShowSearchDropdown(false);
    setSearchQuery('');
    searchInputRef.current?.blur();
    navigate(path);
  };

  const handleSearchKeyDown = (event) => {
    if (!showSearchDropdown) {
      if (event.key === 'ArrowDown' || event.key === 'Enter') {
        setShowSearchDropdown(true);
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex((prev) =>
        filteredRoutes.length > 0 ? (prev + 1) % filteredRoutes.length : 0
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex((prev) =>
        filteredRoutes.length > 0
          ? (prev - 1 + filteredRoutes.length) % filteredRoutes.length
          : 0
      );
    } else if (event.key === 'Enter' && filteredRoutes[highlightedIndex]) {
      event.preventDefault();
      handleNavigateFromSearch(filteredRoutes[highlightedIndex].path);
    }
  };

  const handleLogout = () => {
    setIsLoggingOut(true);
    document.body.classList.add('fade-out-exit');
    setTimeout(() => {
      localStorage.removeItem('token');
      localStorage.removeItem('tokenExpiry');
      localStorage.removeItem('user');
      document.body.classList.remove('fade-out-exit');
      navigate('/login');
    }, 2000);
  };

  const avatarSrc = !avatarError ? resolveAvatarSrc(userState?.profile_picture) : null;
  const userInitials =
    userState?.full_name
      ?.trim()
      .split(/\s+/)
      .map((n) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase() || 'U';
  const baseRouteMeta = ROUTE_META[location.pathname] || {
    title: 'Workspace',
    section: 'Portal',
    icon: LayoutDashboard,
  };
  const currentRouteMeta =
    location.pathname === '/dashboard' && !isAdmin
      ? { ...baseRouteMeta, title: 'My Dashboard', section: 'Workspace' }
      : baseRouteMeta;
  const RouteIcon = currentRouteMeta.icon;
  const unreadPreview = notifications.slice(0, 10);

  return (
    <>
      {isLoggingOut && (
        <div className="fullscreen-loader">
          <div className="loader-logo-container">
            <img src="/img/logo.jpg" alt="WorkTrack Logo" className="loader-logo" />
            <div className="loader-spinner"></div>
          </div>
          <div className="loader-text">Logging out...</div>
        </div>
      )}

      <header className="global-header">
        {/* Left: Brand & Current Route Context */}
        <div className="header-left-widget">
          <button
            type="button"
            className="header-logo-section"
            onClick={() => navigate('/dashboard')}
            title="Go to Dashboard"
          >
            <div className="logo-icon-wrapper">
              {!logoError ? (
                <img
                  src="/img/logo.jpg"
                  alt="WorkTrack Logo"
                  className="header-brand-img"
                  onError={() => setLogoError(true)}
                />
              ) : (
                <span className="header-brand-fallback">W</span>
              )}
            </div>
            <div className="header-brand-text">
              <span className="logo-text">WorkTrack</span>
              <span className="logo-subtext">
                {isAdmin ? 'Admin Console' : 'Staff Portal'}
              </span>
            </div>
          </button>

          <div className="header-divider" />

          <div className="header-route-pill" title={`${currentRouteMeta.section} / ${currentRouteMeta.title}`}>
            <RouteIcon size={13} className="header-route-icon" />
            <span className="header-route-section">{currentRouteMeta.section}</span>
            <span className="header-route-sep">/</span>
            <span className="header-route-title">{currentRouteMeta.title}</span>
          </div>
        </div>

        {/* Center: Quick Jump Search */}
        <div className="header-center-hub">
          <div className="header-search-container" ref={searchContainerRef}>
            <div className={`header-search-box ${showSearchDropdown ? 'is-focused' : ''}`}>
              <Search size={14} className="header-search-icon" />
              <input
                ref={searchInputRef}
                type="text"
                className="header-search-input"
                placeholder="Quick jump to page..."
                aria-label="Quick jump to page"
                value={searchQuery}
                onFocus={() => {
                  setShowDropdown(false);
                  setShowProfileDropdown(false);
                  setShowSearchDropdown(true);
                }}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setShowSearchDropdown(true);
                }}
                onKeyDown={handleSearchKeyDown}
              />
              {searchQuery ? (
                <button
                  type="button"
                  className="header-search-clear"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                >
                  <X size={12} />
                </button>
              ) : (
                <kbd className="header-kbd-hint">Ctrl K</kbd>
              )}
            </div>

            {showSearchDropdown && (
              <div className="header-search-dropdown glass">
                <div className="header-search-dropdown-header">
                  <span>Quick Navigation</span>
                  <span className="header-search-count">
                    {filteredRoutes.length} {filteredRoutes.length === 1 ? 'page' : 'pages'}
                  </span>
                </div>
                <div className="header-search-results">
                  {filteredRoutes.length === 0 ? (
                    <div className="header-search-empty">
                      No matching pages for &ldquo;{searchQuery}&rdquo;
                    </div>
                  ) : (
                    filteredRoutes.map((route, idx) => {
                      const ItemIcon = route.icon;
                      const isActive = location.pathname === route.path;
                      return (
                        <button
                          key={route.path}
                          type="button"
                          className={`header-search-item ${
                            idx === highlightedIndex ? 'is-highlighted' : ''
                          } ${isActive ? 'is-current' : ''}`}
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          onClick={() => handleNavigateFromSearch(route.path)}
                        >
                          <div className="header-search-item-icon">
                            <ItemIcon size={15} />
                          </div>
                          <div className="header-search-item-meta">
                            <span className="header-search-item-title">{route.label}</span>
                            <span className="header-search-item-desc">{route.description}</span>
                          </div>
                          <span className="header-search-item-badge">
                            {isActive ? 'Current' : route.category}
                          </span>
                          <CornerDownLeft size={12} className="header-search-enter-hint" />
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Telemetry, Quick Actions, Notifications & Profile */}
        <div className="header-actions">
          <div className="header-telemetry-pill">
            <div className="header-date-section">
              <CalendarIcon size={14} />
              <span>{getLocalDate()}</span>
            </div>

            <div className="header-divider compact" />

            <div className="us-time-badge">
              <span className="time-live-dot" aria-hidden="true" />
              <Globe size={13} className="globe-icon" />
              <span className="time-label">US ET</span>
              <span className="time-value">{getUSTime()}</span>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn theme-toggle-btn"
            title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            aria-label="Toggle color theme"
            onClick={toggleTheme}
          >
            {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
          </button>

          <div className="notification-container" ref={dropdownRef}>
            <button
              type="button"
              className={`icon-btn notification-btn ${showDropdown ? 'is-open' : ''}`}
              title="Notifications"
              aria-label="Notifications"
              aria-expanded={showDropdown}
              onClick={() => {
                setShowProfileDropdown(false);
                setShowSearchDropdown(false);
                setShowDropdown((prev) => !prev);
              }}
            >
              <Bell size={18} />
              {unreadCount > 0 && (
                <span className="badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
              )}
            </button>

            {showDropdown && (
              <div className="notification-dropdown glass">
                <div className="notification-header">
                  <div className="notification-header-title">
                    <h4>{notifTab === 'announcements' ? 'Announcements' : 'Notifications'}</h4>
                    {notifTab === 'notifications' && unreadCount > 0 && (
                      <span className="notif-unread-pill">{unreadCount} new</span>
                    )}
                    {notifTab === 'announcements' && recentAnnouncements.length > 0 && (
                      <span className="notif-unread-pill is-ann">{recentAnnouncements.length} active</span>
                    )}
                  </div>
                  <div className="notification-header-actions">
                    {notifTab === 'notifications' && unreadCount > 0 && (
                      <button
                        type="button"
                        className="clear-unread-btn"
                        onClick={markAllAsRead}
                      >
                        <Check size={13} /> Mark read
                      </button>
                    )}
                    <button
                      type="button"
                      className="clear-btn"
                      onClick={() => setShowDropdown(false)}
                      aria-label="Close notifications"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                <div className="notification-tab-toggle" role="tablist" aria-label="Notification view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={notifTab === 'notifications'}
                    className={`notif-tab-btn ${notifTab === 'notifications' ? 'active' : ''}`}
                    onClick={() => setNotifTab('notifications')}
                  >
                    <Bell size={13} />
                    <span>Notifications</span>
                    {unreadCount > 0 && <span className="notif-tab-count">{unreadCount}</span>}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={notifTab === 'announcements'}
                    className={`notif-tab-btn is-announcement ${notifTab === 'announcements' ? 'active' : ''}`}
                    onClick={() => setNotifTab('announcements')}
                  >
                    <Megaphone size={13} />
                    <span>Announcements</span>
                    {recentAnnouncements.length > 0 && (
                      <span className="notif-tab-count is-ann">{recentAnnouncements.length}</span>
                    )}
                  </button>
                </div>

                <div className="notification-list">
                  {notifTab === 'announcements' ? (
                    recentAnnouncements.length === 0 ? (
                      <div className="empty-state">
                        <Megaphone size={22} />
                        <span>No announcements posted in the last 3 days</span>
                      </div>
                    ) : (
                      recentAnnouncements.map((ann) => {
                        const annImg = ann.image_path
                          ? `${API_BASE}/announcements.php?action=image&id=${ann.id}&v=${encodeURIComponent(ann.image_path)}`
                          : null;
                        const secsLeft = Number(ann.seconds_remaining || 0);
                        const daysLeft = Math.floor(secsLeft / 86400);
                        const hrsLeft = Math.floor((secsLeft % 86400) / 3600);
                        const ttlText = daysLeft >= 1
                          ? `${daysLeft}d ${hrsLeft}h left`
                          : hrsLeft >= 1
                            ? `${hrsLeft}h left`
                            : 'Expiring soon';

                        return (
                          <div
                            key={`ann-${ann.id}`}
                            className="notification-item is-announcement-item unread"
                            style={{ cursor: 'pointer' }}
                            onClick={() => {
                              setShowDropdown(false);
                              navigate('/announcements');
                            }}
                          >
                            {annImg ? (
                              <div className="notif-ann-thumb">
                                <img src={annImg} alt={ann.title} />
                              </div>
                            ) : (
                              <div className="notification-icon is-ann">
                                <Megaphone size={14} />
                              </div>
                            )}
                            <div className="notification-content">
                              <p className="notif-ann-title">{ann.title}</p>
                              <p className="notif-ann-snippet">{ann.description}</p>
                              <span className="time">
                                {ann.author_name || 'Admin'} • {ttlText}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )
                  ) : unreadPreview.length === 0 ? (
                    <div className="empty-state">
                      <Bell size={22} />
                      <span>All caught up — no notifications</span>
                    </div>
                  ) : (
                    unreadPreview.map((notif) => (
                      <div
                        key={notif.id}
                        className={`notification-item ${parseInt(notif.is_read, 10) === 0 ? 'unread' : ''}`}
                        style={{
                          cursor: (notif.message || '').toLowerCase().includes('announcement')
                            ? 'pointer'
                            : 'default',
                        }}
                        onClick={() => {
                          if ((notif.message || '').toLowerCase().includes('announcement')) {
                            setShowDropdown(false);
                            navigate('/announcements');
                          }
                        }}
                      >
                        <div className="notification-icon">
                          <Check size={14} />
                        </div>
                        <div className="notification-content">
                          <p>{notif.message}</p>
                          <span className="time">
                            {new Date(notif.timestamp || notif.created_at).toLocaleString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                              hour12: true,
                            })}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="profile-container" ref={profileDropdownRef}>
            <button
              type="button"
              className={`profile-trigger ${showProfileDropdown ? 'is-open' : ''}`}
              aria-expanded={showProfileDropdown}
              onClick={() => {
                setShowDropdown(false);
                setShowSearchDropdown(false);
                setShowProfileDropdown((prev) => !prev);
              }}
            >
              <div className="avatar-circle enhanced-avatar">
                {avatarSrc ? (
                  <img
                    src={avatarSrc}
                    alt={userState?.full_name || 'User'}
                    onError={() => setAvatarError(true)}
                  />
                ) : (
                  <span>{userInitials}</span>
                )}
              </div>
              <div className="profile-info-trigger">
                <span className="profile-name-trigger">{userState?.full_name || 'User'}</span>
                <span className="profile-role-trigger">
                  {isAdmin ? 'Admin' : 'Employee'}
                </span>
              </div>
              <ChevronDown
                size={15}
                className={`profile-chevron ${showProfileDropdown ? 'open' : ''}`}
              />
            </button>

            {showProfileDropdown && (
              <div className="profile-dropdown glass">
                <div className="profile-dropdown-header">
                  <div className="avatar-circle enhanced-avatar dropdown-avatar">
                    {avatarSrc ? (
                      <img
                        src={avatarSrc}
                        alt={userState?.full_name || 'User'}
                        onError={() => setAvatarError(true)}
                      />
                    ) : (
                      <span>{userInitials}</span>
                    )}
                  </div>
                  <div className="profile-dropdown-identity">
                    <span className="profile-dropdown-name">
                      {userState?.full_name || 'User'}
                    </span>
                    <div className="profile-dropdown-meta">
                      <span className="profile-dropdown-role-badge">
                        {isAdmin ? 'Administrator' : 'Employee'}
                      </span>
                      {userState?.username && (
                        <span className="profile-dropdown-username">@{userState.username}</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="profile-dropdown-body">
                  <button
                    type="button"
                    className="profile-dropdown-item"
                    onClick={() => {
                      setShowProfileDropdown(false);
                      navigate('/profile');
                    }}
                  >
                    <User size={15} /> My Profile
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      className="profile-dropdown-item"
                      onClick={() => {
                        setShowProfileDropdown(false);
                        navigate('/sent-emails');
                      }}
                    >
                      <Mail size={15} /> Sent Email Directory
                    </button>
                  )}
                  <div className="dropdown-divider" />
                  <button
                    type="button"
                    className="profile-dropdown-item text-danger"
                    onClick={handleLogout}
                  >
                    <LogOut size={15} /> Log Out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>
    </>
  );
};

export default Header;
