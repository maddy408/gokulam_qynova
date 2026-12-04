import { useState, useEffect, useCallback, useMemo, useRef } from 'react';

/**
 * Reusable hook for table row selection and automatic monetary total calculation.
 *
 * @param {Object} options
 * @param {Array} options.rows - Currently displayed/filtered rows.
 * @param {Function} options.getRowKey - (row, index) => string unique key for each row.
 * @param {Function} [options.getAmount] - Optional (row) => number|string monetary amount extractor.
 * @param {string|number} [options.resetTrigger] - Primitive value; when it changes, selection is cleared.
 */
export function useTableSelection({ rows = [], getRowKey, getAmount, resetTrigger }) {
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const getRowKeyRef = useRef(getRowKey);
  getRowKeyRef.current = getRowKey;
  const getAmountRef = useRef(getAmount);
  getAmountRef.current = getAmount;

  useEffect(() => {
    setSelectedKeys(new Set());
  }, [resetTrigger]);

  const clearSelection = useCallback(() => {
    setSelectedKeys(new Set());
  }, []);

  const toggleRow = useCallback((row, idx, forceChecked) => {
    const key = String(getRowKeyRef.current(row, idx));
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      const shouldSelect = forceChecked !== undefined ? forceChecked : !next.has(key);
      if (shouldSelect) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  }, []);

  const toggleAll = useCallback((checked) => {
    if (checked) {
      setSelectedKeys(new Set(rows.map((r, i) => String(getRowKeyRef.current(r, i)))));
    } else {
      setSelectedKeys(new Set());
    }
  }, [rows]);

  const isSelected = useCallback((row, idx) => {
    return selectedKeys.has(String(getRowKeyRef.current(row, idx)));
  }, [selectedKeys]);

  const {
    allDisplayedSelected,
    someDisplayedSelected,
    selectedRows,
    selectedCount,
    selectedTotalAmount,
  } = useMemo(() => {
    const keyFn = getRowKeyRef.current;
    const amtFn = getAmountRef.current;
    const allSel = rows.length > 0 && rows.every((r, i) => selectedKeys.has(String(keyFn(r, i))));
    const someSel = rows.some((r, i) => selectedKeys.has(String(keyFn(r, i))));
    const selRows = rows.filter((r, i) => selectedKeys.has(String(keyFn(r, i))));
    const totalAmt = amtFn
      ? selRows.reduce((sum, r) => sum + (parseFloat(amtFn(r)) || 0), 0)
      : 0;
    return {
      allDisplayedSelected: allSel,
      someDisplayedSelected: someSel,
      selectedRows: selRows,
      selectedCount: selRows.length,
      selectedTotalAmount: totalAmt,
    };
  }, [rows, selectedKeys]);

  return {
    selectedKeys,
    setSelectedKeys,
    selectedRows,
    selectedCount,
    selectedTotalAmount,
    allDisplayedSelected,
    someDisplayedSelected,
    isSelected,
    toggleRow,
    toggleAll,
    clearSelection,
  };
}
