const { Client } = require('ssh2');

const sshConfig = {
  host: '45.199.139.18',
  port: 22,
  username: 'hustle_822',
  password: 'xP1)L2bSyJA*'
};

const conn = new Client();
conn.on('ready', () => {
  console.log('SSH Connection Established.');
  
  const cmd = `mysql -u hustle_822_chit_user -p'Uthish@1010' hustle_822_gokulamfinance -e "SET FOREIGN_KEY_CHECKS = 0; TRUNCATE TABLE collections; TRUNCATE TABLE emi_schedules; TRUNCATE TABLE loans; TRUNCATE TABLE customers; TRUNCATE TABLE audit_logs; UPDATE users SET last_token = NULL; SET FOREIGN_KEY_CHECKS = 1; SELECT 'DB Reset Completed Successfully' AS status;"`;
  
  console.log('Executing direct MySQL truncate command on server...');
  conn.exec(cmd, (execErr, stream) => {
    if (execErr) {
      console.error(execErr);
      conn.end();
      return;
    }
    stream.on('close', (code) => {
      console.log(`Execution completed with exit code: ${code}`);
      conn.end();
    }).on('data', (data) => {
      process.stdout.write(data);
    }).stderr.on('data', (data) => {
      process.stderr.write(data);
    });
  });
}).on('error', (err) => {
  console.error('Connection error:', err);
}).connect(sshConfig);
