import React, { useRef } from 'react';

/**
 * Custom date input component that uses the browser's native date picker,
 * but forces the visible format to be DD/MM/YYYY across all systems.
 */
export default function FormattedDateInput({ value, onChange, className, style, required, min, max, id }) {
  const dateInputRef = useRef(null);

  // Format YYYY-MM-DD to DD/MM/YYYY for display
  const getDisplayValue = (val) => {
    if (!val) return '';
    const parts = val.split('-');
    if (parts.length !== 3) return val;
    const [year, month, day] = parts;
    return `${day}/${month}/${year}`;
  };

  const handleOpenPicker = () => {
    if (dateInputRef.current) {
      if (typeof dateInputRef.current.showPicker === 'function') {
        try {
          dateInputRef.current.showPicker();
        } catch (e) {
          dateInputRef.current.focus();
        }
      } else {
        dateInputRef.current.focus();
      }
    }
  };

  return (
    <div style={{ position: 'relative', width: '100%', ...style }}>
      {/* Visual text input showing DD/MM/YYYY format */}
      <input
        type="text"
        id={id ? `${id}-visible` : undefined}
        className={className}
        value={getDisplayValue(value)}
        placeholder="DD/MM/YYYY"
        readOnly
        onClick={handleOpenPicker}
        style={{
          width: '100%',
          cursor: 'pointer',
          caretColor: 'transparent' // Hide text input cursor
        }}
      />
      {/* Invisible overlay native date picker input */}
      <input
        type="date"
        id={id}
        ref={dateInputRef}
        value={value || ''}
        onChange={onChange}
        min={min}
        max={max}
        required={required}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          opacity: 0,
          cursor: 'pointer'
        }}
      />
    </div>
  );
}
