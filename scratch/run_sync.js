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
  
  // Kill any existing port 5001 listener first
  const cmd = `
    pkill -f "php -S 0.0.0.0:5001" || true
    sleep 1
    
    echo "=== RUNNING PHP SERVER SYNC ==="
    php -S 0.0.0.0:5001 /var/www/15c43b3c-b5fa-4692-a055-b471fb02a399/api-gokulam-fincance.qynova.in/index.php &
    PHP_PID=$!
    
    sleep 2
    
    echo "=== TESTING ENDPOINT WITH CURL ==="
    curl -i http://127.0.0.1:5001/api/auth/verify
    
    sleep 1
    kill -9 $PHP_PID || true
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
