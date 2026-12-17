const express = require('express');
const router = express.Router();
const db = require('../config/db');
const auth = require('../middleware/auth');
const { logActivity } = require('../utils/audit');

const normText = (val) => String(val || '').trim().replace(/\s+/g, ' ').toLowerCase();

// Shared helper to compute installment metrics & Paid/Unpaid status for a list of loans
async function computeLoanScheduleMetrics(loanRows) {
  const metricsByLoan = new Map();
  if (!Array.isArray(loanRows) || loanRows.length === 0) {
    return metricsByLoan;
  }

  const loanIds = loanRows.map(l => l.id);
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

  const scheduleStatsMap = new Map();
  for (const s of schedRows) {
    scheduleStatsMap.set(s.loan_id, {
      schedule_count: parseInt(s.schedule_count || 0, 10),
      total_due: parseFloat(s.total_due || 0),
      total_paid: parseFloat(s.total_paid || 0),
      schedule_outstanding: parseFloat(s.schedule_outstanding || 0)
    });
  }

  const [allSchedRows] = await db.query(
    `SELECT id, loan_id, installment_number, due_date, amount_due, amount_paid, paid_date, status
     FROM emi_schedules
     WHERE loan_id IN (${loanPlaceholders}) AND is_deleted = 0
     ORDER BY installment_number ASC, id ASC`,
    loanIds
  );

  const schedulesByLoan = new Map();
  for (const sr of allSchedRows) {
    if (!schedulesByLoan.has(sr.loan_id)) {
      schedulesByLoan.set(sr.loan_id, []);
    }
    schedulesByLoan.get(sr.loan_id).push({
      id: sr.id,
      installment_number: parseInt(sr.installment_number || 0, 10),
      due_date: sr.due_date,
      amount_due: parseFloat(sr.amount_due || 0),
      amount_paid: parseFloat(sr.amount_paid || 0),
      paid_date: sr.paid_date,
      status: sr.status
    });
  }

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  for (const l of loanRows) {
    const stats = scheduleStatsMap.get(l.id);
    const scheds = schedulesByLoan.get(l.id) || [];
    const scheduleCount = stats ? stats.schedule_count : 0;
    const hasSchedules = scheduleCount > 0;
    const isClosedStatus = l.status === 'completed' || l.status === 'foreclosed';

    let currentInstallment = null;
    let collectionStatus = 'NO LOAN / NO COLLECTION RECORD';

    if (scheds.length > 0) {
      const partialInst = scheds.find(s => s.amount_paid > 0 && s.amount_paid < s.amount_due);
      const dueUnpaid = scheds.find(
        s => s.amount_paid < s.amount_due && s.due_date && String(s.due_date).slice(0, 10) <= todayStr
      );
      const lastPaid = [...scheds].reverse().find(s => s.amount_paid >= s.amount_due && s.amount_due > 0);
      const targetInst = dueUnpaid || partialInst || lastPaid || scheds[0];
      const due = targetInst.amount_due;
      const paid = targetInst.amount_paid;
      let instStatus = 'UNPAID';
      if (paid >= due && due > 0) {
        instStatus = 'PAID';
      } else if (paid > 0 && paid < due) {
        instStatus = 'PARTIALLY PAID';
      } else if (targetInst.due_date && String(targetInst.due_date).slice(0, 10) < todayStr) {
        instStatus = 'OVERDUE';
      }
      currentInstallment = {
        id: targetInst.id,
        installment_number: targetInst.installment_number,
        due_date: targetInst.due_date,
        amount_due: due,
        amount_paid: paid,
        status: instStatus
      };
      collectionStatus = isClosedStatus ? 'PAID' : instStatus;
    } else if (isClosedStatus) {
      collectionStatus = 'PAID';
    } else {
      collectionStatus = 'UNPAID';
    }

    metricsByLoan.set(l.id, {
      has_schedules: hasSchedules,
      schedule_count: scheduleCount,
      total_due: stats ? stats.total_due : 0,
      total_paid: stats ? stats.total_paid : 0,
      outstanding_balance: hasSchedules
        ? stats.schedule_outstanding
        : (isClosedStatus ? 0 : null),
      current_installment: currentInstallment,
      collection_status: collectionStatus
    });
  }

  return metricsByLoan;
}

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
        AND (
          s.customer_type = 'special'
          OR EXISTS (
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
      const q = String(search).trim().toLowerCase().replace(/\s+/g, ' ');
      consolidated = consolidated.filter(item =>
        (item.nominee_name && item.nominee_name.trim().toLowerCase().replace(/\s+/g, ' ').includes(q)) ||
        (item.nominee_mobile && item.nominee_mobile.trim().toLowerCase().includes(q)) ||
        item.nominee_customer_codes.some(code => code.trim().toLowerCase().includes(q))
      );
    }

    consolidated.sort((a, b) => {
      if (b.linked_customer_count !== a.linked_customer_count) {
        return b.linked_customer_count - a.linked_customer_count;
      }
      return String(a.nominee_name || '').localeCompare(String(b.nominee_name || ''));
    });

    const [[{ totalCustomers }]] = await db.query('SELECT COUNT(*) AS totalCustomers FROM customers WHERE is_deleted = 0');

    // Enrich each group with active chit card & Paid/Unpaid summary (including leader's own loans)
    if (consolidated.length > 0) {
      const [activeLoans] = await db.query(`
        SELECT l.id, l.customer_id, l.status, l.chit_card_brought,
               c.nominee_id, c.nominee_name
        FROM loans l
        JOIN customers c ON l.customer_id = c.id
        WHERE l.is_deleted = 0 AND c.is_deleted = 0 AND l.status = 'active'
      `);
      const loanMetrics = await computeLoanScheduleMetrics(activeLoans);

      const groupByLeaderId = new Map();
      const groupByLeaderName = new Map();
      for (const g of consolidated) {
        g.total_cards = 0;
        g.cards_brought = 0;
        g.cards_not_brought = 0;
        g.paid_count = 0;
        g.unpaid_count = 0;
        for (const nid of g.nominee_ids) {
          groupByLeaderId.set(nid, g);
        }
        if (g.nominee_name) {
          groupByLeaderName.set(normText(g.nominee_name), g);
        }
      }

      for (const loan of activeLoans) {
        // Match either by leader's own customer_id, member's nominee_id, or legacy nominee_name
        const targetGroup =
          groupByLeaderId.get(loan.customer_id) ||
          (loan.nominee_id ? groupByLeaderId.get(loan.nominee_id) : null) ||
          (loan.nominee_name ? groupByLeaderName.get(normText(loan.nominee_name)) : null);
        if (!targetGroup) continue;

        targetGroup.total_cards += 1;
        if (loan.chit_card_brought) {
          targetGroup.cards_brought += 1;
        } else {
          targetGroup.cards_not_brought += 1;
        }
        const m = loanMetrics.get(loan.id);
        if (m && m.collection_status === 'PAID') {
          targetGroup.paid_count += 1;
        } else {
          targetGroup.unpaid_count += 1;
        }
      }
    }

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
        totalCustomers: parseInt(totalCustomers || 0, 10),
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
        where += ` AND (c.id IN (${placeholders}) OR c.nominee_id IN (${placeholders}) OR (c.nominee_id IS NULL AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))))`;
        params.push(...parsedIds, ...parsedIds, nominee_name.trim());
      } else {
        where += ` AND (c.id IN (${placeholders}) OR c.nominee_id IN (${placeholders}))`;
        params.push(...parsedIds, ...parsedIds);
      }
    } else if (nominee_id && parseInt(nominee_id) > 0) {
      if (nominee_name && nominee_name.trim() !== '') {
        where += ' AND (c.id = ? OR c.nominee_id = ? OR (c.nominee_id IS NULL AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))))';
        params.push(parseInt(nominee_id), parseInt(nominee_id), nominee_name.trim());
      } else {
        where += ' AND (c.id = ? OR c.nominee_id = ?)';
        params.push(parseInt(nominee_id), parseInt(nominee_id));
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
          l.excess_balance,
          l.chit_card_brought,
          l.chit_card_brought_at
        FROM loans l
        WHERE l.customer_id IN (${custPlaceholders}) AND l.is_deleted = 0
        ORDER BY l.start_date DESC, l.id DESC`,
        customerIds
      );

      const metricsByLoan = await computeLoanScheduleMetrics(loanRows);

      for (const l of loanRows) {
        const m = metricsByLoan.get(l.id) || {};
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
          chit_card_brought: Boolean(l.chit_card_brought),
          chit_card_brought_at: l.chit_card_brought_at || null,
          has_schedules: m.has_schedules || false,
          schedule_count: m.schedule_count || 0,
          total_due: m.total_due || 0,
          total_paid: m.total_paid || 0,
          outstanding_balance: m.outstanding_balance !== undefined ? m.outstanding_balance : null,
          current_installment: m.current_installment || null,
          collection_status: m.collection_status || 'NO LOAN / NO COLLECTION RECORD'
        };

        if (!loansByCustomer.has(l.customer_id)) {
          loansByCustomer.set(l.customer_id, []);
        }
        loansByCustomer.get(l.customer_id).push(loanObj);
      }
    }

    const leaderIdSet = new Set(
      parsedIds.length > 0
        ? parsedIds
        : (nominee_id && parseInt(nominee_id) > 0 ? [parseInt(nominee_id)] : [])
    );

    rows.forEach(r => {
      r.is_group_leader = leaderIdSet.has(r.id);
      r.total_loan_amount = parseFloat(r.total_loan_amount || 0);
      r.active_loans_count = parseInt(r.active_loans_count || 0, 10);
      r.loans = loansByCustomer.get(r.id) || [];
    });

    // Show Group Leader first, then linked members alphabetically
    rows.sort((a, b) => {
      if (a.is_group_leader !== b.is_group_leader) {
        return a.is_group_leader ? -1 : 1;
      }
      return String(a.customer_name || '').localeCompare(String(b.customer_name || ''));
    });

    res.json({ data: rows, total: rows.length });
  } catch (err) {
    console.error('Error fetching nominee customers:', err);
    res.status(500).json({ error: err.message });
  }
});

// Helper to assign member IDs to a Special Customer group leader
async function assignMembersToGroup(conn, leaderId, memberIds, reassign = false) {
  const [leaders] = await conn.query(
    'SELECT id, name, customer_code, mobile FROM customers WHERE id = ? AND is_deleted = 0 LIMIT 1',
    [leaderId]
  );
  if (leaders.length === 0) {
    return { status: 404, error: 'Selected Special Customer / Group Leader not found' };
  }
  const leader = leaders[0];

  // Mark leader as special customer
  await conn.query('UPDATE customers SET customer_type = "special" WHERE id = ?', [leader.id]);

  const uniqueMemberIds = [...new Set(
    (Array.isArray(memberIds) ? memberIds : [])
      .map(id => parseInt(id, 10))
      .filter(id => Number.isInteger(id) && id > 0 && id !== leader.id)
  )];

  if (uniqueMemberIds.length === 0) {
    return { status: 200, leader, assignedCount: 0 };
  }

  const placeholders = uniqueMemberIds.map(() => '?').join(', ');
  const [memberRows] = await conn.query(
    `SELECT id, name, customer_code, nominee_id, nominee_name FROM customers WHERE id IN (${placeholders}) AND is_deleted = 0`,
    uniqueMemberIds
  );

  // Check if any member already belongs to a different group
  if (!reassign) {
    const conflicts = memberRows.filter(
      m => m.nominee_id && parseInt(m.nominee_id, 10) !== leader.id
    );
    if (conflicts.length > 0) {
      return {
        status: 409,
        error: `Some customers already belong to another Special Customer group: ${conflicts.map(c => `${c.name} (${c.nominee_name || 'Group #' + c.nominee_id})`).join(', ')}`,
        conflicts: conflicts.map(c => ({ id: c.id, name: c.name, existing_leader: c.nominee_name }))
      };
    }
  }

  await conn.query(
    `UPDATE customers SET nominee_id = ?, nominee_name = ? WHERE id IN (${placeholders}) AND is_deleted = 0`,
    [leader.id, leader.name, ...uniqueMemberIds]
  );

  return { status: 200, leader, assignedCount: memberRows.length };
}

// POST /api/nominees/groups — Create Special Customer Group & assign members
router.post('/groups', auth, async (req, res) => {
  const leaderId = parseInt(req.body?.leader_id, 10);
  const memberIds = Array.isArray(req.body?.member_ids) ? req.body.member_ids : [];
  const reassign = Boolean(req.body?.reassign);

  if (!Number.isInteger(leaderId) || leaderId <= 0) {
    return res.status(400).json({ error: 'Please select a Special Customer / Group Leader' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await assignMembersToGroup(conn, leaderId, memberIds, reassign);
    if (result.status !== 200) {
      await conn.rollback();
      return res.status(result.status).json({ error: result.error, conflicts: result.conflicts });
    }

    await logActivity(
      conn,
      req.userId,
      'Special Customer Group Updated',
      `Set ${result.leader.name} (${result.leader.customer_code}) as Special Customer and mapped ${result.assignedCount} member(s)`
    );

    await conn.commit();
    res.json({
      message: 'Special Customer group saved successfully',
      leader: result.leader,
      assignedCount: result.assignedCount
    });
  } catch (err) {
    await conn.rollback();
    console.error('Create special customer group error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// POST /api/nominees/groups/:leaderId/members — Add members to an existing group
router.post('/groups/:leaderId/members', auth, async (req, res) => {
  const leaderId = parseInt(req.params.leaderId, 10);
  const memberIds = Array.isArray(req.body?.member_ids) ? req.body.member_ids : [];
  const reassign = Boolean(req.body?.reassign);

  if (!Number.isInteger(leaderId) || leaderId <= 0) {
    return res.status(400).json({ error: 'Invalid Special Customer ID' });
  }
  if (memberIds.length === 0) {
    return res.status(400).json({ error: 'Please select at least one customer to add' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await assignMembersToGroup(conn, leaderId, memberIds, reassign);
    if (result.status !== 200) {
      await conn.rollback();
      return res.status(result.status).json({ error: result.error, conflicts: result.conflicts });
    }

    await logActivity(
      conn,
      req.userId,
      'Special Group Members Added',
      `Added ${result.assignedCount} customer(s) under Special Customer ${result.leader.name}`
    );

    await conn.commit();
    res.json({
      message: 'Customers added to group successfully',
      assignedCount: result.assignedCount
    });
  } catch (err) {
    await conn.rollback();
    console.error('Add group members error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  } finally {
    conn.release();
  }
});

// DELETE /api/nominees/groups/:leaderId/members/:memberId — Remove only the group link
router.delete('/groups/:leaderId/members/:memberId', auth, async (req, res) => {
  const leaderId = parseInt(req.params.leaderId, 10);
  const memberId = parseInt(req.params.memberId, 10);
  if (!Number.isInteger(leaderId) || !Number.isInteger(memberId)) {
    return res.status(400).json({ error: 'Invalid customer or group ID' });
  }

  try {
    const [existing] = await db.query(
      'SELECT id, name, customer_code FROM customers WHERE id = ? AND is_deleted = 0 LIMIT 1',
      [memberId]
    );
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    await db.query(
      'UPDATE customers SET nominee_id = NULL, nominee_name = NULL WHERE id = ? AND is_deleted = 0',
      [memberId]
    );

    await logActivity(
      db,
      req.userId,
      'Special Group Member Removed',
      `Removed ${existing[0].name} (${existing[0].customer_code}) from Special Customer group #${leaderId}`
    );

    res.json({ message: 'Customer removed from group successfully' });
  } catch (err) {
    console.error('Remove group member error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  }
});

// GET /api/nominees/chit-cards — Cross-group chit card & payment status tracker
router.get('/chit-cards', auth, async (req, res) => {
  const { nominee_id, card_status, payment_status, search } = req.query;
  try {
    const [loanRows] = await db.query(`
      SELECT
        l.id AS loan_id,
        l.id,
        l.customer_id,
        l.loan_code,
        l.loan_amount,
        l.emi_amount,
        l.loan_type,
        l.status,
        l.chit_card_brought,
        l.chit_card_brought_at,
        c.name AS customer_name,
        c.customer_code,
        c.mobile AS customer_mobile,
        c.customer_type,
        c.nominee_id,
        c.nominee_name,
        CASE
          WHEN c.customer_type = 'special' AND (c.nominee_id IS NULL OR c.nominee_id = c.id) THEN c.id
          ELSE COALESCE(nom.id, c.nominee_id)
        END AS leader_id,
        CASE
          WHEN c.customer_type = 'special' AND (c.nominee_id IS NULL OR c.nominee_id = c.id) THEN c.name
          ELSE COALESCE(nom.name, c.nominee_name)
        END AS leader_name,
        CASE
          WHEN c.customer_type = 'special' AND (c.nominee_id IS NULL OR c.nominee_id = c.id) THEN c.customer_code
          ELSE COALESCE(nom.customer_code, '')
        END AS leader_code,
        CASE
          WHEN c.customer_type = 'special' AND (c.nominee_id IS NULL OR c.nominee_id = c.id) THEN c.mobile
          ELSE COALESCE(nom.mobile, '')
        END AS leader_mobile,
        CASE
          WHEN c.customer_type = 'special' AND (c.nominee_id IS NULL OR c.nominee_id = c.id) THEN 1
          ELSE 0
        END AS is_group_leader
      FROM loans l
      JOIN customers c ON l.customer_id = c.id
      LEFT JOIN customers nom ON c.nominee_id = nom.id AND nom.is_deleted = 0
      WHERE l.is_deleted = 0
        AND c.is_deleted = 0
        AND l.status = 'active'
        AND (
          c.customer_type = 'special'
          OR c.nominee_id IS NOT NULL
          OR (c.nominee_name IS NOT NULL AND TRIM(c.nominee_name) != '')
        )
      ORDER BY leader_name ASC, is_group_leader DESC, c.name ASC, l.id DESC
    `);

    const metricsByLoan = await computeLoanScheduleMetrics(loanRows);

    let items = loanRows.map(r => {
      const m = metricsByLoan.get(r.id) || {};
      const collectionStatus = m.collection_status || 'UNPAID';
      return {
        loan_id: r.loan_id,
        loan_code: r.loan_code,
        loan_amount: parseFloat(r.loan_amount || 0),
        emi_amount: parseFloat(r.emi_amount || 0),
        loan_type: r.loan_type,
        customer_id: r.customer_id,
        customer_name: r.customer_name,
        customer_code: r.customer_code,
        customer_mobile: r.customer_mobile || '',
        is_group_leader: Boolean(r.is_group_leader),
        leader_id: r.leader_id || null,
        leader_name: r.leader_name || 'Unassigned',
        leader_code: r.leader_code || '',
        leader_mobile: r.leader_mobile || '',
        chit_card_brought: Boolean(r.chit_card_brought),
        chit_card_brought_at: r.chit_card_brought_at || null,
        current_installment: m.current_installment || null,
        collection_status: collectionStatus,
        total_paid: m.total_paid || 0,
        outstanding_balance: m.outstanding_balance !== undefined ? m.outstanding_balance : null
      };
    });

    // Optional group filter
    if (nominee_id && String(nominee_id).trim() !== '' && String(nominee_id).toLowerCase() !== 'all') {
      const targetGroupId = parseInt(nominee_id, 10);
      if (Number.isInteger(targetGroupId) && targetGroupId > 0) {
        items = items.filter(i => i.leader_id === targetGroupId);
      }
    }

    // Summary counts before card_status / payment_status filters (but after group filter)
    const summary = {
      totalCards: items.length,
      broughtCount: items.filter(i => i.chit_card_brought).length,
      notBroughtCount: items.filter(i => !i.chit_card_brought).length,
      paidCount: items.filter(i => i.collection_status === 'PAID').length,
      unpaidCount: items.filter(i => i.collection_status !== 'PAID').length
    };

    if (card_status === 'brought') {
      items = items.filter(i => i.chit_card_brought);
    } else if (card_status === 'not_brought') {
      items = items.filter(i => !i.chit_card_brought);
    }

    if (payment_status === 'paid') {
      items = items.filter(i => i.collection_status === 'PAID');
    } else if (payment_status === 'unpaid') {
      items = items.filter(i => i.collection_status !== 'PAID');
    }

    if (search && String(search).trim() !== '') {
      const q = normText(search);
      items = items.filter(i =>
        normText(i.customer_name).includes(q) ||
        normText(i.customer_code).includes(q) ||
        normText(i.customer_mobile).includes(q) ||
        normText(i.loan_code).includes(q) ||
        normText(i.leader_name).includes(q) ||
        normText(i.leader_code).includes(q)
      );
    }

    res.json({ data: items, total: items.length, summary });
  } catch (err) {
    console.error('Error fetching chit cards tracker:', err);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/nominees/loans/:loanId/chit-card — Toggle or set chit card brought status
router.put('/loans/:loanId/chit-card', auth, async (req, res) => {
  const loanId = parseInt(req.params.loanId, 10);
  if (!Number.isInteger(loanId) || loanId <= 0) {
    return res.status(400).json({ error: 'Invalid loan ID' });
  }

  const brought = Boolean(req.body?.brought);
  try {
    const [existing] = await db.query(
      `SELECT l.id, l.loan_code, c.name AS customer_name
       FROM loans l
       JOIN customers c ON l.customer_id = c.id
       WHERE l.id = ? AND l.is_deleted = 0 LIMIT 1`,
      [loanId]
    );
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Loan not found' });
    }

    if (brought) {
      await db.query(
        'UPDATE loans SET chit_card_brought = 1, chit_card_brought_at = NOW(), chit_card_brought_by = ? WHERE id = ?',
        [req.userId, loanId]
      );
    } else {
      await db.query(
        'UPDATE loans SET chit_card_brought = 0, chit_card_brought_at = NULL, chit_card_brought_by = NULL WHERE id = ?',
        [loanId]
      );
    }

    const [[updated]] = await db.query(
      'SELECT id, chit_card_brought, chit_card_brought_at FROM loans WHERE id = ?',
      [loanId]
    );

    await logActivity(
      db,
      req.userId,
      'Chit Card Status Updated',
      `Marked chit card for ${existing[0].customer_name} (${existing[0].loan_code}) as ${brought ? 'Brought' : 'Not Brought'}`
    );

    res.json({
      loan_id: loanId,
      chit_card_brought: Boolean(updated.chit_card_brought),
      chit_card_brought_at: updated.chit_card_brought_at || null
    });
  } catch (err) {
    console.error('Update chit card status error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  }
});

// PUT /api/nominees/groups/:leaderId/chit-cards/bulk — Bulk mark/reset chit cards for a group
router.put('/groups/:leaderId/chit-cards/bulk', auth, async (req, res) => {
  const leaderId = parseInt(req.params.leaderId, 10);
  if (!Number.isInteger(leaderId) || leaderId <= 0) {
    return res.status(400).json({ error: 'Invalid Special Customer ID' });
  }

  const brought = Boolean(req.body?.brought);
  try {
    const [leaders] = await db.query(
      'SELECT id, name FROM customers WHERE id = ? AND is_deleted = 0 LIMIT 1',
      [leaderId]
    );
    if (leaders.length === 0) {
      return res.status(404).json({ error: 'Special Customer not found' });
    }
    const leader = leaders[0];

    let result;
    if (brought) {
      [result] = await db.query(
        `UPDATE loans l
         JOIN customers c ON l.customer_id = c.id
         SET l.chit_card_brought = 1, l.chit_card_brought_at = NOW(), l.chit_card_brought_by = ?
         WHERE l.is_deleted = 0 AND l.status = 'active' AND c.is_deleted = 0
           AND (c.id = ? OR c.nominee_id = ? OR (c.nominee_id IS NULL AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))))`,
        [req.userId, leaderId, leaderId, leader.name]
      );
    } else {
      [result] = await db.query(
        `UPDATE loans l
         JOIN customers c ON l.customer_id = c.id
         SET l.chit_card_brought = 0, l.chit_card_brought_at = NULL, l.chit_card_brought_by = NULL
         WHERE l.is_deleted = 0 AND l.status = 'active' AND c.is_deleted = 0
           AND (c.id = ? OR c.nominee_id = ? OR (c.nominee_id IS NULL AND LOWER(TRIM(c.nominee_name)) = LOWER(TRIM(?))))`,
        [leaderId, leaderId, leader.name]
      );
    }

    await logActivity(
      db,
      req.userId,
      'Group Chit Cards Bulk Updated',
      `Marked ${result.affectedRows} chit card(s) in ${leader.name}'s group as ${brought ? 'Brought' : 'Not Brought'}`
    );

    res.json({
      leader_id: leaderId,
      brought,
      updatedCount: result.affectedRows || 0
    });
  } catch (err) {
    console.error('Bulk update group chit cards error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  }
});

module.exports = router;
