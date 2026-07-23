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
    // Extract just the YYYY-MM-DD portion (handling space or T separators)
    const cleanDate = val.split(/[T ]/)[0];
    const parts = cleanDate.split('-');
    if (parts.length !== 3) return val;
    const [year, month, day] = parts;
    return `${day}/${month}/${year}`;
  };

  const triggerPicker = () => {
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
    <div 
      style={{ position: 'relative', width: '100%', ...style }}
      onClick={triggerPicker}
    >
      {/* Visual text input showing DD/MM/YYYY format */}
      <input
        type="text"
        id={id ? `${id}-visible` : undefined}
        className={className}
        value={getDisplayValue(value)}
        placeholder="DD/MM/YYYY"
        readOnly
        style={{
          width: '100%',
          cursor: 'pointer',
          caretColor: 'transparent',
          pointerEvents: 'none' // Clicks will pass through to the container / overlay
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
        onClick={(e) => {
          // Prevent infinite recursion since clicking triggers container click
          e.stopPropagation();
          try {
            if (typeof e.target.showPicker === 'function') {
              e.target.showPicker();
            }
          } catch (err) {
            // fallback
          }
        }}
        onFocus={(e) => {
          try {
            if (typeof e.target.showPicker === 'function') {
              e.target.showPicker();
            }
          } catch (err) {
            // fallback
          }
        }}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          opacity: 0,
          cursor: 'pointer',
          zIndex: 2
        }}
      />
    </div>
  );
}
