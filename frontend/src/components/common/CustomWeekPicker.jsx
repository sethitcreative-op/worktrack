import React, { useState, useEffect, useRef, useLayoutEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon } from 'lucide-react';
import './CustomWeekPicker.css';

const parseMonthFromValue = (val) => {
  if (val) {
    const parts = val.split('-').map(Number);
    if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      return new Date(parts[0], parts[1] - 1, 1);
    }
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
};

const CustomWeekPicker = ({ value, onChange, className = '' }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [currentMonth, setCurrentMonth] = useState(() => parseMonthFromValue(value));
  const [popupStyle, setPopupStyle] = useState({ top: 0, left: 0, visibility: 'hidden' });

  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const popupRef = useRef(null);

  // Sync displayed month when value changes externally (e.g. "Today" button)
  useEffect(() => {
    if (value) {
      setCurrentMonth(parseMonthFromValue(value));
    }
  }, [value]);

  const updatePopupPosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popupWidth = popupRef.current?.offsetWidth || 320;
    const popupHeight = popupRef.current?.offsetHeight || 310;
    const margin = 8;

    let left = rect.left;
    if (left + popupWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popupWidth - margin);
    }
    if (left < margin) {
      left = margin;
    }

    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    let top = rect.bottom + margin;
    if (spaceBelow < popupHeight && spaceAbove > spaceBelow) {
      top = Math.max(margin, rect.top - popupHeight - margin);
    }

    setPopupStyle({
      position: 'fixed',
      top: `${Math.round(top)}px`,
      left: `${Math.round(left)}px`,
      visibility: 'visible'
    });
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePopupPosition();
    window.addEventListener('resize', updatePopupPosition);
    window.addEventListener('scroll', updatePopupPosition, true);
    return () => {
      window.removeEventListener('resize', updatePopupPosition);
      window.removeEventListener('scroll', updatePopupPosition, true);
    };
  }, [isOpen, updatePopupPosition]);

  // Close when clicking outside both trigger and portaled popup
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event) => {
      const inTrigger = containerRef.current && containerRef.current.contains(event.target);
      const inPopup = popupRef.current && popupRef.current.contains(event.target);
      if (!inTrigger && !inPopup) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Helper to format date for display (e.g., Aug 6 - Aug 12, 2026)
  const getDisplayValue = () => {
    if (!value) return "Select Week";
    const [y, m, d] = value.split('-').map(Number);
    const start = new Date(y, m - 1, d);
    const end = new Date(y, m - 1, d + 6);

    const startStr = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const endStr = end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

    // If same year, we can just use the year at the end
    if (start.getFullYear() === end.getFullYear()) {
      return `${startStr} - ${endStr}`;
    }
    return `${startStr}, ${start.getFullYear()} - ${endStr}`;
  };

  const nextMonth = (e) => {
    e.stopPropagation();
    setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1));
  };

  const prevMonth = (e) => {
    e.stopPropagation();
    setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1));
  };

  // Build the calendar grid starting on Thursday
  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();

  const firstDayOfMonth = new Date(year, month, 1);
  const dayOfWeek = firstDayOfMonth.getDay();

  // Thursday is 4. Offset calculation:
  const diff = (dayOfWeek + 7 - 4) % 7;

  const startDate = new Date(firstDayOfMonth);
  startDate.setDate(firstDayOfMonth.getDate() - diff);

  const weeks = [];
  let currentDay = new Date(startDate);

  // Always 6 rows for standard calendar views
  for (let i = 0; i < 6; i++) {
    const week = [];
    const weekStartDate = new Date(currentDay);

    for (let j = 0; j < 7; j++) {
      week.push(new Date(currentDay));
      currentDay.setDate(currentDay.getDate() + 1);
    }

    // The value of the row is its Thursday (index 0)
    const yStr = weekStartDate.getFullYear();
    const mStr = String(weekStartDate.getMonth() + 1).padStart(2, '0');
    const dStr = String(weekStartDate.getDate()).padStart(2, '0');
    const rowValue = `${yStr}-${mStr}-${dStr}`;

    weeks.push({
      days: week,
      value: rowValue
    });
  }

  const handleRowClick = (rowValue) => {
    onChange(rowValue);
    setIsOpen(false);
  };

  const toggleOpen = () => {
    setIsOpen(prev => {
      const next = !prev;
      if (next && value) {
        setCurrentMonth(parseMonthFromValue(value));
      }
      return next;
    });
  };

  return (
    <div className={`custom-week-picker ${className}`} ref={containerRef}>
      <div
        ref={triggerRef}
        role="button"
        tabIndex={0}
        className="custom-week-picker-input"
        onClick={toggleOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleOpen();
          }
        }}
      >
        <span>{getDisplayValue()}</span>
        <CalendarIcon size={16} className="calendar-icon" />
      </div>

      {isOpen && createPortal(
        <div
          ref={popupRef}
          className="custom-week-picker-popup"
          style={popupStyle}
        >
          <div className="custom-week-picker-header">
            <button type="button" className="nav-btn" onClick={prevMonth}><ChevronLeft size={16} /></button>
            <div className="current-month">
              {currentMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
            </div>
            <button type="button" className="nav-btn" onClick={nextMonth}><ChevronRight size={16} /></button>
          </div>

          <div className="custom-week-picker-grid">
            <div className="grid-header">
              <div>Thu</div>
              <div>Fri</div>
              <div>Sat</div>
              <div>Sun</div>
              <div>Mon</div>
              <div>Tue</div>
              <div>Wed</div>
            </div>

            <div className="grid-body">
              {weeks.map((week, idx) => {
                const isSelected = value === week.value;
                return (
                  <div
                    key={idx}
                    className={`grid-row ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleRowClick(week.value)}
                  >
                    {week.days.map((day, dIdx) => {
                      const isOtherMonth = day.getMonth() !== month;
                      const isToday = new Date().toDateString() === day.toDateString();
                      return (
                        <div
                          key={dIdx}
                          className={`grid-cell ${isOtherMonth ? 'other-month' : ''} ${isToday ? 'today' : ''}`}
                        >
                          {day.getDate()}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default CustomWeekPicker;
