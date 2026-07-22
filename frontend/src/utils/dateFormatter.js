/**
 * Safe, timezone-independent formatter to output MM/DD/YYYY
 * @param {string|null} dateStr - Date string from backend (e.g. YYYY-MM-DD or ISO string)
 * @returns {string} Formatted date (MM/DD/YYYY) or '-' if empty
 */
export const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  
  // Extract just the YYYY-MM-DD portion (handling space or T separators)
  const cleanDate = dateStr.split(/[T ]/)[0];
  const parts = cleanDate.split('-');
  
  if (parts.length !== 3) return cleanDate; // Fallback to raw string if format is unexpected
  
  const [year, month, day] = parts;
  return `${month}/${day}/${year}`;
};
