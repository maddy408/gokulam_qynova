const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');

const normText = (val) => String(val || '').trim().replace(/\s+/g, ' ').toLowerCase();

// GET /api/nominees
router.get('/', auth, async (req, res) => {
  const { search } = req.query;
  try {
    const groupQuery = `
      SELECT 
        s.id AS nominee_id,
        s.name AS nominee_name,
        COALESCE(s.mobile, '') AS nominee_mobile,
        COALESCE(s.address, '') AS nominee_address,
        COALESCE(s.customer_code, '') AS nominee_customer_code,
        s.customer_type,
        (
          SELECT COUNT(*) 
          FROM customers c 
          WHERE c.is_deleted = 0 
            AND c.nominee_id = s.id
        ) AS id_linked_count,
        (
          SELECT COUNT(*) 
          FROM customers c 
          WHERE c.is_deleted = 0 
            AND c.nominee_id IS NULL
            AND c.nominee_name IS NOT NULL
            AND TRIM(c.nominee_name) != ''
            AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(s.name))
        ) AS legacy_linked_count
      FROM customers s
      WHERE s.is_deleted = 0
        AND EXISTS (
          SELECT 1
          FROM customers c
          WHERE c.is_deleted = 0
            AND (
              c.nominee_id = s.id
              OR (
                c.nominee_id IS NULL
                AND c.nominee_name IS NOT NULL
                AND TRIM(c.nominee_name) != ''
                AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(s.name))
              )
            )
        )
      ORDER BY s.id ASC
    `;

    const page = req.query.page ? parseInt(req.query.page) : null;
    const limitParam = req.query.limit;

    const [rows] = await db.query(groupQuery);

    // Consolidate duplicate nominee records that share identical normalized name, mobile, and address
    const groupedMap = new Map();
    for (const r of rows) {
      const idCount = parseInt(r.id_linked_count || 0);
      const legacyCount = parseInt(r.legacy_linked_count || 0);
      const identityKey = `${normText(r.nominee_name)}|${normText(r.nominee_mobile)}|${normText(r.nominee_address)}`;

      if (!groupedMap.has(identityKey)) {
        groupedMap.set(identityKey, {
          nominee_key: r.nominee_id,
          nominee_id: r.nominee_id,
          nominee_ids: [r.nominee_id],
          nominee_name: r.nominee_name,
          nominee_mobile: r.nominee_mobile,
          nominee_address: r.nominee_address,
          nominee_customer_code: r.nominee_customer_code,
          nominee_customer_codes: r.nominee_customer_code ? [r.nominee_customer_code] : [],
          customer_type: r.customer_type,
          id_linked_count: idCount,
          legacy_linked_count: legacyCount,
          linked_customer_count: idCount + legacyCount
        });
      } else {
        const existing = groupedMap.get(identityKey);
        existing.nominee_ids.push(r.nominee_id);
        if (r.nominee_customer_code && !existing.nominee_customer_codes.includes(r.nominee_customer_code)) {
          existing.nominee_customer_codes.push(r.nominee_customer_code);
        }
        existing.id_linked_count += idCount;
        existing.legacy_linked_count = Math.max(existing.legacy_linked_count, legacyCount);
        existing.linked_customer_count = existing.id_linked_count + existing.legacy_linked_count;
      }
    }

    let consolidated = Array.from(groupedMap.values());

    if (search && String(search).trim() !== '') {
      const q = String(search).trim().toLowerCase();
      consolidated = consolidated.filter(item =>
        (item.nominee_name && item.nominee_name.toLowerCase().includes(q)) ||
        (item.nominee_mobile && item.nominee_mobile.toLowerCase().includes(q)) ||
        item.nominee_customer_codes.some(code => code.toLowerCase().includes(q))
      );
    }

    consolidated.sort((a, b) => {
      if (b.linked_customer_count !== a.linked_customer_count) {
        return b.linked_customer_count - a.linked_customer_count;
      }
      return String(a.nominee_name || '').localeCompare(String(b.nominee_name || ''));
    });

    const totalLinkedCustomers = consolidated.reduce((sum, item) => sum + item.linked_customer_count, 0);
    const totalCount = consolidated.length;
    let paginatedRows = consolidated;

    if (page && limitParam && String(limitParam).toLowerCase() !== 'all') {
      const limitVal = Math.max(1, parseInt(limitParam) || 20);
      const offsetVal = Math.max(0, (page - 1) * limitVal);
      paginatedRows = consolidated.slice(offsetVal, offsetVal + limitVal);
    }

    res.json({
      data: paginatedRows,
      total: totalCount,
      summary: {
        totalNominees: totalCount,
        totalLinkedCustomers
      }
    });
  } catch (err) {
    console.error('Error fetching nominees:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/nominees/customers
router.get('/customers', auth, async (req, res) => {
  const { nominee_id, nominee_ids, nominee_name } = req.query;
  try {
    const params = [];
    let where = 'WHERE c.is_deleted = 0';

    const parsedIds = nominee_ids
      ? String(nominee_ids)
          .split(',')
          .map(id => parseInt(id.trim(), 10))
          .filter(id => Number.isInteger(id) && id > 0)
      : [];

    if (parsedIds.length > 0) {
      const placeholders = parsedIds.map(() => '?').join(', ');
      if (nominee_name && nominee_name.trim() !== '') {
        where += ` AND (c.nominee_id IN (${placeholders}) OR (c.nominee_id IS NULL AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))))`;
        params.push(...parsedIds, nominee_name.trim());
      } else {
        where += ` AND c.nominee_id IN (${placeholders})`;
        params.push(...parsedIds);
      }
    } else if (nominee_id && parseInt(nominee_id) > 0) {
      if (nominee_name && nominee_name.trim() !== '') {
        where += ' AND (c.nominee_id = ? OR (c.nominee_id IS NULL AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))))';
        params.push(parseInt(nominee_id), nominee_name.trim());
      } else {
        where += ' AND c.nominee_id = ?';
        params.push(parseInt(nominee_id));
      }
    } else if (nominee_name && nominee_name.trim() !== '') {
      where += ' AND c.nominee_id IS NULL AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))';
      params.push(nominee_name.trim());
    } else {
      return res.json({ data: [] });
    }

    const query = `
      SELECT 
        c.id,
        c.customer_code,
        c.name as customer_name,
        c.mobile,
        c.aadhaar_number,
        c.address,
        c.customer_type,
        c.nominee_id,
        c.nominee_name,
        (SELECT GROUP_CONCAT(l.loan_code SEPARATOR ', ') FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS active_loan_codes,
        (SELECT COALESCE(SUM(l.loan_amount), 0) FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS total_loan_amount,
        (SELECT COUNT(l.id) FROM loans l WHERE l.customer_id = c.id AND l.is_deleted = 0) AS active_loans_count
      FROM customers c
      ${where}
      ORDER BY c.name ASC, c.id ASC
    `;

    const [rows] = await db.query(query, params);

    const customerIds = rows.map(r => r.id);
    const loansByCustomer = new Map();

    if (customerIds.length > 0) {
      const custPlaceholders = customerIds.map(() => '?').join(', ');
      const [loanRows] = await db.query(
        `SELECT 
          l.id,
          l.customer_id,
          l.loan_code,
          l.loan_amount,
          l.emi_amount,
          l.loan_type,
          l.no_of_count,
          l.start_date,
          l.status,
          l.disbursed_amount,
          l.excess_balance
        FROM loans l
        WHERE l.customer_id IN (${custPlaceholders}) AND l.is_deleted = 0
        ORDER BY l.start_date DESC, l.id DESC`,
        customerIds
      );

      const loanIds = loanRows.map(l => l.id);
      const scheduleStatsMap = new Map();

      if (loanIds.length > 0) {
        const loanPlaceholders = loanIds.map(() => '?').join(', ');
        const [schedRows] = await db.query(
          `SELECT 
            loan_id,
            COUNT(*) AS schedule_count,
            COALESCE(SUM(amount_due), 0) AS total_due,
            COALESCE(SUM(amount_paid), 0) AS total_paid,
            COALESCE(SUM(GREATEST(0, amount_due - amount_paid)), 0) AS schedule_outstanding
          FROM emi_schedules
          WHERE loan_id IN (${loanPlaceholders}) AND is_deleted = 0
          GROUP BY loan_id`,
          loanIds
        );

        for (const s of schedRows) {
          scheduleStatsMap.set(s.loan_id, {
            schedule_count: parseInt(s.schedule_count || 0, 10),
            total_due: parseFloat(s.total_due || 0),
            total_paid: parseFloat(s.total_paid || 0),
            schedule_outstanding: parseFloat(s.schedule_outstanding || 0)
          });
        }
      }

      for (const l of loanRows) {
        const stats = scheduleStatsMap.get(l.id);
        const scheduleCount = stats ? stats.schedule_count : 0;
        const hasSchedules = scheduleCount > 0;
        const isClosedStatus = l.status === 'completed' || l.status === 'foreclosed';

        const loanObj = {
          id: l.id,
          customer_id: l.customer_id,
          loan_code: l.loan_code,
          loan_amount: parseFloat(l.loan_amount || 0),
          emi_amount: parseFloat(l.emi_amount || 0),
          loan_type: l.loan_type,
          no_of_count: parseInt(l.no_of_count || 0, 10),
          start_date: l.start_date,
          status: l.status || 'active',
          disbursed_amount: l.disbursed_amount !== null ? parseFloat(l.disbursed_amount) : null,
          excess_balance: parseFloat(l.excess_balance || 0),
          has_schedules: hasSchedules,
          schedule_count: scheduleCount,
          total_due: stats ? stats.total_due : 0,
          total_paid: stats ? stats.total_paid : 0,
          outstanding_balance: hasSchedules
            ? stats.schedule_outstanding
            : (isClosedStatus ? 0 : null)
        };

        if (!loansByCustomer.has(l.customer_id)) {
          loansByCustomer.set(l.customer_id, []);
        }
        loansByCustomer.get(l.customer_id).push(loanObj);
      }
    }

    rows.forEach(r => {
      r.total_loan_amount = parseFloat(r.total_loan_amount || 0);
      r.active_loans_count = parseInt(r.active_loans_count || 0, 10);
      r.loans = loansByCustomer.get(r.id) || [];
    });

    res.json({ data: rows, total: rows.length });
  } catch (err) {
    console.error('Error fetching nominee customers:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
