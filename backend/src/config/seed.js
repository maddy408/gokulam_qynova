const bcrypt = require('bcryptjs');
const db = require('./db');

const seedDatabase = async () => {
  try {
    console.log('Seeding database...');

    // 1. Seed Users
    const [existingUsers] = await db.query('SELECT * FROM users LIMIT 1');
    let adminUserId = null;
    let employeeUserId = null;

    const isDevDb = (process.env.DB_NAME && process.env.DB_NAME.includes('dev'));
    const adminUser = isDevDb ? 'admin' : 'gokulfin';
    const adminPass = isDevDb ? 'admin@2026' : 'gokul@2026';
    const adminName = isDevDb ? 'Dev Admin' : 'Gokul Admin';
    
    const memberPrefix = isDevDb ? 'member' : 'gokulmember';
    const memberPass = isDevDb ? 'member@2026' : 'gokulmember@2026';
    const memberNamePrefix = isDevDb ? 'Dev Member' : 'Gokul Member';

    if (existingUsers.length === 0) {
      console.log('Creating default users...');
      const adminPasswordHash = await bcrypt.hash(adminPass, 10);
      const employeePasswordHash = await bcrypt.hash(memberPass, 10);

      const [adminResult] = await db.query(
        'INSERT INTO users (username, password, name, role) VALUES (?, ?, ?, ?)',
        [adminUser, adminPasswordHash, adminName, 'admin']
      );
      adminUserId = adminResult.insertId;

      const [empResult] = await db.query(
        'INSERT INTO users (username, password, name, role) VALUES (?, ?, ?, ?)',
        [`${memberPrefix}1`, employeePasswordHash, `${memberNamePrefix} 1`, 'member']
      );
      employeeUserId = empResult.insertId;

      // Seed more employee accounts for dev only (member2 to member4)
      if (isDevDb) {
        for (let i = 2; i <= 4; i++) {
          await db.query(
            'INSERT INTO users (username, password, name, role) VALUES (?, ?, ?, ?)',
            [`${memberPrefix}${i}`, employeePasswordHash, `${memberNamePrefix} ${i}`, 'member']
          );
        }
      }
      console.log('Users created successfully.');
    } else {
      // Find existing user IDs
      const [admins] = await db.query('SELECT id FROM users WHERE username = ?', [adminUser]);
      adminUserId = admins.length > 0 ? admins[0].id : null;
      const [employees] = await db.query('SELECT id FROM users WHERE username = ?', [`${memberPrefix}1`]);
      employeeUserId = employees.length > 0 ? employees[0].id : null;
      if (!adminUserId) adminUserId = existingUsers[0].id;
      if (!employeeUserId) employeeUserId = existingUsers[0].id;
    }

    // 2. Seed Loan Settings
    const [existingSettings] = await db.query('SELECT * FROM loan_settings LIMIT 1');
    if (existingSettings.length === 0) {
      console.log('Creating default loan settings...');
      await db.query(
        'INSERT INTO loan_settings (weekly_collection_day, monthly_collection_type, monthly_collection_day_week_number, monthly_collection_day_of_week, monthly_collection_date_number, updated_by) VALUES (?, ?, ?, ?, ?, ?)',
        [1, 'day_of_week', 4, 1, 4, adminUserId] // Weekly = Monday (1), Monthly = 4th Monday
      );
      console.log('Loan settings created successfully.');
    }

    // 3. Seed Customers (10 entries)
    const [existingCustomers] = await db.query('SELECT * FROM customers LIMIT 1');
    if (existingCustomers.length === 0 && process.env.SEED_SAMPLE_DATA === 'true') {
      console.log('Creating 10 sample customers...');
      const customersData = [
        { code: 'GF-CUST-0001', name: 'Ramesh Kumar', mobile: '9876543210', address: '12, Anna Nagar, Chennai', checks: 'CHQ10023, CHQ10024' },
        { code: 'GF-CUST-0002', name: 'Suresh Babu', mobile: '9876543211', address: '45, Gandhipuram, Coimbatore', checks: 'CHQ20091' },
        { code: 'GF-CUST-0003', name: 'Meena Kumari', mobile: '9876543212', address: '9, KK Nagar, Madurai', checks: '' },
        { code: 'GF-CUST-0004', name: 'Vijay Anand', mobile: '9876543213', address: '78, Fort Road, Trichy', checks: 'CHQ30045, CHQ30046, CHQ30047' },
        { code: 'GF-CUST-0005', name: 'Anitha Raj', mobile: '9876543214', address: '32, VOC Street, Salem', checks: 'CHQ40012' },
        { code: 'GF-CUST-0006', name: 'Prakash Raj', mobile: '9876543215', address: '14, Netaji Road, Erode', checks: '' },
        { code: 'GF-CUST-0007', name: 'Divya Dharshini', mobile: '9876543216', address: '5, Raja Street, Tiruppur', checks: 'CHQ50089' },
        { code: 'GF-CUST-0008', name: 'Karthik Raja', mobile: '9876543217', address: '11, Big Bazar, Vellore', checks: 'CHQ60034' },
        { code: 'GF-CUST-0009', name: 'Saranya Devi', mobile: '9876543218', address: '22, Pillaiyar Kovil St, Nellai', checks: '' },
        { code: 'GF-CUST-0010', name: 'Manikandan S', mobile: '9876543219', address: '18, Railway Station Rd, Tanjore', checks: 'CHQ70051' }
      ];

      for (const cust of customersData) {
        await db.query(
          'INSERT INTO customers (customer_code, name, mobile, address, check_numbers, created_by) VALUES (?, ?, ?, ?, ?, ?)',
          [cust.code, cust.name, cust.mobile, cust.address, cust.checks, adminUserId]
        );
      }
      console.log('Customers created successfully.');

      // 4. Seed Loans and Installments for some customers
      // We will seed 4 active loans
      console.log('Creating sample loans and schedules...');
      const [custRows] = await db.query('SELECT id FROM customers ORDER BY id LIMIT 4');
      const startDates = ['2026-06-01', '2026-06-15', '2026-05-01', '2026-05-15'];
      
      // Let's write schedule generator helper for seeding
      const generateScheduleForSeeding = (type, startDateStr, count, emi) => {
        const schedule = [];
        let current = new Date(startDateStr);
        if (type === 'weekly') {
          // next Monday
          while (current.getDay() !== 1) {
            current.setDate(current.getDate() + 1);
          }
          for (let i = 1; i <= count; i++) {
            schedule.push({
              installment_number: i,
              due_date: new Date(current).toISOString().split('T')[0],
              amount_due: emi
            });
            current.setDate(current.getDate() + 7);
          }
        } else {
          // monthly: 4th Monday of each month
          let year = current.getFullYear();
          let month = current.getMonth();
          if (current.getDate() > 25) { // fallback if date is too late in the month
            month++;
          }
          for (let i = 1; i <= count; i++) {
            // Find 4th Monday of this month
            let countMondays = 0;
            let date = new Date(year, month, 1);
            let dueDate = null;
            while (date.getMonth() === month % 12) {
              if (date.getDay() === 1) {
                countMondays++;
                if (countMondays === 4) {
                  dueDate = new Date(date);
                  break;
                }
              }
              date.setDate(date.getDate() + 1);
            }
            if (!dueDate) {
              // Fail-safe
              dueDate = new Date(year, month, 25);
            }
            schedule.push({
              installment_number: i,
              due_date: dueDate.toISOString().split('T')[0],
              amount_due: emi
            });
            month++;
          }
        }
        return schedule;
      };

      const loansData = [
        { customer_id: custRows[0].id, code: 'GF-LN-0001', amount: 50000.00, emi: 5000.00, type: 'weekly', count: 10, start: startDates[0] },
        { customer_id: custRows[1].id, code: 'GF-LN-0002', amount: 10000.00, emi: 1000.00, type: 'weekly', count: 10, start: startDates[1] },
        { customer_id: custRows[2].id, code: 'GF-LN-0003', amount: 100000.00, emi: 20000.00, type: 'monthly', count: 5, start: startDates[2] },
        { customer_id: custRows[3].id, code: 'GF-LN-0004', amount: 30000.00, emi: 6000.00, type: 'monthly', count: 5, start: startDates[3] }
      ];

      for (const loan of loansData) {
        const [loanResult] = await db.query(
          'INSERT INTO loans (customer_id, loan_code, loan_amount, emi_amount, loan_type, no_of_count, start_date, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [loan.customer_id, loan.code, loan.amount, loan.emi, loan.type, loan.count, loan.start, adminUserId]
        );
        const loanId = loanResult.insertId;

        // Generate schedule
        const schedules = generateScheduleForSeeding(loan.type, loan.start, loan.count, loan.emi);
        for (const s of schedules) {
          await db.query(
            'INSERT INTO emi_schedules (loan_id, installment_number, due_date, amount_due, created_by) VALUES (?, ?, ?, ?, ?)',
            [loanId, s.installment_number, s.due_date, s.amount_due, adminUserId]
          );
        }
      }
      console.log('Loans and schedules seeded.');

      // 5. Seed some collections
      console.log('Seeding collections transactions (some paid, some split payments)...');
      
      // Let's retrieve some seeded EMI schedules
      const [scheduleRows] = await db.query(
        'SELECT es.id, es.loan_id, es.amount_due, l.loan_type FROM emi_schedules es JOIN loans l ON es.loan_id = l.id ORDER BY es.id'
      );
      
      if (scheduleRows.length > 0) {
        // Collect first installment of Loan 1 (Ramesh) - fully paid Cash
        await db.query(
          'INSERT INTO collections (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, payment_mode, payment_date, remarks, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [scheduleRows[0].loan_id, scheduleRows[0].id, 5000.00, 5000.00, 0.00, 'Cash', '2026-06-05', 'Collected full emi', employeeUserId]
        );
        await db.query(
          'UPDATE emi_schedules SET amount_paid = 5000.00, status = "paid", paid_date = "2026-06-05" WHERE id = ?',
          [scheduleRows[0].id]
        );

        // Collect second installment of Loan 1 (Ramesh) - split payment (part cash, part UPI)
        await db.query(
          'INSERT INTO collections (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, payment_mode, payment_date, remarks, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [scheduleRows[1].loan_id, scheduleRows[1].id, 5000.00, 2000.00, 3000.00, 'Split', '2026-06-12', 'Split collection cash+upi', employeeUserId]
        );
        await db.query(
          'UPDATE emi_schedules SET amount_paid = 5000.00, status = "paid", paid_date = "2026-06-12" WHERE id = ?',
          [scheduleRows[1].id]
        );

        // Collect third installment of Loan 1 (Ramesh) - partial payment UPI
        await db.query(
          'INSERT INTO collections (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, payment_mode, payment_date, remarks, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [scheduleRows[2].loan_id, scheduleRows[2].id, 3000.00, 0.00, 3000.00, 'UPI', '2026-06-19', 'Partial collection online', employeeUserId]
        );
        await db.query(
          'UPDATE emi_schedules SET amount_paid = 3000.00, status = "partially_paid", paid_date = "2026-06-19" WHERE id = ?',
          [scheduleRows[2].id]
        );

        // Collect first installment of Loan 3 (Meena - monthly) - fully paid UPI
        // Find index of first monthly schedule
        const monthlyIndex = scheduleRows.findIndex(r => r.loan_type === 'monthly');
        if (monthlyIndex !== -1) {
          const row = scheduleRows[monthlyIndex];
          await db.query(
            'INSERT INTO collections (loan_id, emi_schedule_id, amount_received, amount_cash, amount_upi, payment_mode, payment_date, remarks, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [row.loan_id, row.id, 20000.00, 0.00, 20000.00, 'UPI', '2026-05-25', 'Monthly collection through gpay', employeeUserId]
          );
          await db.query(
            'UPDATE emi_schedules SET amount_paid = 20000.00, status = "paid", paid_date = "2026-05-25" WHERE id = ?',
            [row.id]
          );
        }
      }
      console.log('Collection transactions seeded.');
    } else {
      console.log('Customers already exist. Skipping seed data.');
    }

    console.log('Seeding completed successfully!');
  } catch (err) {
    console.error('Seeding database failed:', err);
    throw err;
  }
};

module.exports = seedDatabase;
