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
    echo "=== WORKING DIRECTORIES OF NODE PROCESSES ==="
    for pid in 25788 25789; do
      echo "PID $pid CWD:"
      readlink -f /proc/$pid/cwd || echo "Could not read CWD"
      echo "PID $pid CMDLINE:"
      cat /proc/$pid/cmdline | tr '\\0' ' ' || echo "Could not read cmdline"
      echo ""
    done

    echo "=== LISTENING PORTS ==="
    ss -lnpt || netstat -lnpt || echo "No ss/netstat command available"

    echo "=== PROCESS LISTENING ON PORT 80/443 ==="
    lsof -i :80 || lsof -i :443 || echo "No lsof command or port info available"
    
    echo "=== WEB SERVER RUNNING PROCESSES ==="
    ps aux | grep -E "nginx|apache|httpd|lsws|cpanel|openlitespeed" | grep -v grep || echo "No matches"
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
