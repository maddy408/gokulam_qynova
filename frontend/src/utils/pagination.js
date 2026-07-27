/**
 * Generates a pagination range with ellipses (e.g., [1, 2, '...', 9, 10])
 * @param {number} currentPage - The current active page
 * @param {number} totalPages - The total number of pages
 * @returns {Array<number|string>} The calculated pagination range
 */
export const getPaginationRange = (currentPage, totalPages) => {
  const current = currentPage;
  const last = totalPages;
  const delta = 2; // Number of pages to show before/after the current page
  const left = current - delta;
  const right = current + delta + 1;
  const range = [];
  const rangeWithDots = [];
  let l;

  for (let i = 1; i <= last; i++) {
    if (i === 1 || i === last || (i >= left && i < right)) {
      range.push(i);
    }
  }

  for (const i of range) {
    if (l) {
      if (i - l === 2) {
        rangeWithDots.push(l + 1);
      } else if (i - l > 2) {
        rangeWithDots.push('...');
      }
    }
    rangeWithDots.push(i);
    l = i;
  }

  return rangeWithDots;
};
