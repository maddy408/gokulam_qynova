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
    echo "=== PHP VERSION ==="
    php -v || echo "php not found"
    
    echo "=== PHP-FPM STATUS ==="
    ps aux | grep php || echo "No php processes"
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
