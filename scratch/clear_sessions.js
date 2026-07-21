const { Client } = require('ssh2');

const sshConfig = {
  host: process.env.SSH_HOST || '45.199.139.18',
  port: parseInt(process.env.SSH_PORT || '22', 10),
  username: process.env.SSH_USER || 'hustle_822',
  password: process.env.SSH_PASS || 'xP1)L2bSyJA*'
};

const conn = new Client();
console.log('Connecting to server to clear all user sessions in DB hustle_822_gokulamfinance...');

conn.on('ready', () => {
  const cmd = `cd /var/www/15c43b3c-b5fa-4692-a055-b471fb02a399/api-gokulam-fincance.qynova.in && php -r "require 'config/db.php'; \\$pdo = getDbConnection(); \\$affected = \\$pdo->exec('UPDATE users SET last_token = NULL'); echo 'SESSIONS_CLEARED_SUCCESSFULLY_COUNT_' . \\$affected;"`;
  
  conn.exec(cmd, (err, stream) => {
    let stdout = '';
    let stderr = '';
    stream.on('close', (code) => {
      console.log('EXIT CODE:', code);
      console.log('STDOUT:', stdout);
      if (stderr) console.log('STDERR:', stderr);
      conn.end();
    }).on('data', (d) => stdout += d.toString()).stderr.on('data', (d) => stderr += d.toString());
  });
}).connect(sshConfig);
