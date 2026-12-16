/**
 * Normalizes a search string or candidate field for case-insensitive,
 * whitespace-tolerant partial matching without mutating displayed values.
 */
export const normalizeSearch = (value) =>
  String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Checks whether a customer/nominee record matches a raw search query
 * across name, customer_code, mobile, or id.
 */
export const matchesCustomerSearch = (customer, rawQuery) => {
  const q = normalizeSearch(rawQuery);
  if (!q) return true;
  if (!customer) return false;
  return (
    normalizeSearch(customer.name).includes(q) ||
    normalizeSearch(customer.customer_code).includes(q) ||
    normalizeSearch(customer.mobile).includes(q) ||
    normalizeSearch(customer.id).includes(q)
  );
};
