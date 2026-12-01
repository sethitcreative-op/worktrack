import React, { useMemo, useState } from 'react';
import {
  Users,
  UserCheck,
  Search,
  X,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Check,
} from 'lucide-react';

const ANNOUNCEMENT_EMAIL_CATEGORIES = [
  'General Announcement',
  'Urgent Notice',
  'Delayed Pay',
  'Payroll Update',
  'Schedule Change',
  'Holiday Notice',
  'Policy Update',
  'Specific',
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const AnnouncementEmailOptions = ({
  senderEmails = [],
  fromEmail,
  onFromEmailChange,
  categoryPreset,
  onCategoryPresetChange,
  customCategory,
  onCustomCategoryChange,
  sendScope,
  onSendScopeChange,
  activeEmployees = [],
  registeredEmployees = [],
  unregisteredEmployees = [],
  selectedIds = [],
  onToggleEmployee,
  onSelectAllRegistered,
  onClearSelected,
  hasImage = false,
  disabled = false,
}) => {
  const [showAllPreview, setShowAllPreview] = useState(false);
  const [specificSearch, setSpecificSearch] = useState('');

  const selectedEmployeeObjects = useMemo(
    () => activeEmployees.filter((emp) => selectedIds.includes(emp.id)),
    [activeEmployees, selectedIds]
  );

  const filteredSpecificEmployees = useMemo(() => {
    const q = specificSearch.trim().toLowerCase();
    return activeEmployees.filter((emp) => {
      if (!q) return true;
      return (
        (emp.full_name || '').toLowerCase().includes(q) ||
        (emp.email || '').toLowerCase().includes(q) ||
        (emp.username || '').toLowerCase().includes(q) ||
        (emp.role || '').toLowerCase().includes(q)
      );
    });
  }, [activeEmployees, specificSearch]);

  return (
    <div className="ann-email-options">
      <div className="ann-email-grid">
        <div className="ann-form-field">
          <label>From (Sender Account)</label>
          <select
            value={fromEmail}
            onChange={(e) => onFromEmailChange(e.target.value)}
            disabled={disabled || senderEmails.length === 0}
          >
            {senderEmails.length > 0 ? (
              senderEmails.map((email) => (
                <option key={email} value={email}>
                  {email}
                </option>
              ))
            ) : (
              <option value="">Loading sender accounts...</option>
            )}
          </select>
        </div>

        <div className="ann-form-field">
          <label>Email Category</label>
          <select
            value={categoryPreset}
            onChange={(e) => onCategoryPresetChange(e.target.value)}
            disabled={disabled}
          >
            {ANNOUNCEMENT_EMAIL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'Specific' ? 'Custom Category...' : cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      {categoryPreset === 'Specific' && (
        <div className="ann-form-field">
          <label>Custom Category Label</label>
          <input
            type="text"
            placeholder="e.g. Memo, System Maintenance, Event Notice..."
            value={customCategory}
            onChange={(e) => onCustomCategoryChange(e.target.value)}
            disabled={disabled}
          />
        </div>
      )}

      <div className="ann-form-field">
        <label>Recipients</label>
        <div className="ann-scope-pills" role="group" aria-label="Email recipient scope">
          <button
            type="button"
            className={`ann-scope-pill ${sendScope === 'all' ? 'active' : ''}`}
            onClick={() => onSendScopeChange('all')}
            disabled={disabled}
          >
            <Users size={14} />
            <span>All Active Employees ({registeredEmployees.length})</span>
          </button>
          <button
            type="button"
            className={`ann-scope-pill ${sendScope === 'specific' ? 'active' : ''}`}
            onClick={() => onSendScopeChange('specific')}
            disabled={disabled}
          >
            <UserCheck size={14} />
            <span>
              Specific Employees{selectedEmployeeObjects.length > 0 ? ` (${selectedEmployeeObjects.length})` : ''}
            </span>
          </button>
        </div>

        {sendScope === 'all' ? (
          <div className="ann-recipient-summary">
            <div className="ann-recipient-summary-row">
              <div className="ann-recipient-badges">
                <span className="ann-count-badge ok">
                  {registeredEmployees.length} active with email (incl. admins)
                </span>
                {unregisteredEmployees.length > 0 && (
                  <span className="ann-count-badge skipped">
                    {unregisteredEmployees.length} no email (skipped)
                  </span>
                )}
              </div>
              <button
                type="button"
                className="ann-preview-toggle"
                onClick={() => setShowAllPreview((v) => !v)}
                disabled={disabled}
              >
                <span>{showAllPreview ? 'Hide list' : 'View list'}</span>
                {showAllPreview ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            </div>

            {showAllPreview && (
              <div className="ann-recipient-preview-list">
                {registeredEmployees.map((emp) => (
                  <div key={emp.id} className="ann-recipient-preview-item">
                    <span className="ann-preview-name">
                      {emp.full_name}
                      {String(emp.role || '').toLowerCase() === 'admin' && (
                        <span className="ann-mini-role">Admin</span>
                      )}
                    </span>
                    <span className="ann-preview-email">{emp.cleanEmail}</span>
                  </div>
                ))}
                {unregisteredEmployees.map((emp) => (
                  <div key={emp.id} className="ann-recipient-preview-item is-unregistered">
                    <span className="ann-preview-name">
                      {emp.full_name}
                      {String(emp.role || '').toLowerCase() === 'admin' && (
                        <span className="ann-mini-role">Admin</span>
                      )}
                    </span>
                    <span className="ann-preview-email">No valid email registered</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="ann-specific-picker">
            {selectedEmployeeObjects.length > 0 && (
              <div className="ann-selected-chips">
                {selectedEmployeeObjects.map((emp) => (
                  <span key={emp.id} className="ann-selected-chip">
                    <span>{emp.full_name}</span>
                    <button
                      type="button"
                      onClick={() => onToggleEmployee(emp)}
                      disabled={disabled}
                      aria-label={`Remove ${emp.full_name}`}
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="ann-specific-toolbar">
              <div className="ann-specific-search">
                <Search size={13} />
                <input
                  type="text"
                  placeholder="Search active employees or admins..."
                  value={specificSearch}
                  onChange={(e) => setSpecificSearch(e.target.value)}
                  disabled={disabled}
                />
                {specificSearch && (
                  <button
                    type="button"
                    className="ann-search-clear"
                    onClick={() => setSpecificSearch('')}
                    aria-label="Clear search"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              <div className="ann-specific-quick-actions">
                <button
                  type="button"
                  onClick={onSelectAllRegistered}
                  disabled={disabled || registeredEmployees.length === 0}
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={onClearSelected}
                  disabled={disabled || selectedIds.length === 0}
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="ann-specific-list">
              {filteredSpecificEmployees.length === 0 ? (
                <div className="ann-specific-empty">No matching active employees found.</div>
              ) : (
                filteredSpecificEmployees.map((emp) => {
                  const cleanEmail = (emp.email || '').trim();
                  const isRegistered = Boolean(cleanEmail && EMAIL_REGEX.test(cleanEmail));
                  const isSelected = selectedIds.includes(emp.id);
                  return (
                    <button
                      type="button"
                      key={emp.id}
                      className={`ann-specific-item ${isSelected ? 'selected' : ''} ${!isRegistered ? 'disabled' : ''}`}
                      disabled={disabled || !isRegistered}
                      onClick={() => onToggleEmployee(emp)}
                    >
                      <span className={`ann-specific-check ${isSelected ? 'checked' : ''}`}>
                        {isSelected && <Check size={12} />}
                      </span>
                      <span className="ann-specific-info">
                        <span className="ann-specific-name">
                          {emp.full_name}
                          {String(emp.role || '').toLowerCase() === 'admin' && (
                            <span className="ann-mini-role">Admin</span>
                          )}
                        </span>
                        <span className="ann-specific-email">
                          {isRegistered ? cleanEmail : 'No valid email registered'}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {hasImage && (
        <div className="ann-image-email-note">
          <ImageIcon size={14} />
          <span>Announcement picture will be embedded inside the email body and included as an attachment.</span>
        </div>
      )}
    </div>
  );
};

export default AnnouncementEmailOptions;
