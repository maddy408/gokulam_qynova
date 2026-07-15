const { spawn } = require('child_process');
const path = require('path');

console.log('Gokulam Finance - PHP Bridge Server Starting...');
const indexPhpPath = path.join(__dirname, 'index.php');

// Spawn PHP built-in server on port 5001
const phpServer = spawn('php', ['-S', '0.0.0.0:5001', indexPhpPath], {
  cwd: __dirname,
  stdio: 'inherit'
});

phpServer.on('close', (code) => {
  console.log(`PHP server process exited with code ${code}`);
  process.exit(code);
});

process.on('SIGTERM', () => {
  console.log('SIGTERM received. Cleaning up PHP server...');
  phpServer.kill();
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received. Cleaning up PHP server...');
  phpServer.kill();
  process.exit(0);
});
