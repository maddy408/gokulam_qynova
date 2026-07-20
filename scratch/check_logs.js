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
  
  const cmd = `
    echo "=== NODE PHP BRIDGE LOGS ==="
    tail -n 100 /var/www/15c43b3c-b5fa-4692-a055-b471fb02a399/api-gokulam-fincance.qynova.in/node_server.log || echo "No node_server.log file"
    
    echo "=== PORT LISTENING ==="
    ss -lnpt | grep 5001 || echo "Port 5001 is NOT listening"
  `;
  
  conn.exec(cmd, (err, stream) => {
    if (err) {
      console.error(err);
      conn.end();
      return;
    }
    stream.on('close', (code) => {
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
