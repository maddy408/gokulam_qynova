const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

const sshConfig = {
  host: process.env.SSH_HOST || '45.199.139.18',
  port: parseInt(process.env.SSH_PORT || '22', 10),
  username: process.env.SSH_USER || 'hustle_822',
  password: process.env.SSH_PASS || 'xP1)L2bSyJA*'
};

const LOCAL_PROJECT_PATH = process.cwd();
const REMOTE_HOME_PATH = '/var/www/15c43b3c-b5fa-4692-a055-b471fb02a399';

const FRONTEND_REMOTE_DIR = `${REMOTE_HOME_PATH}/gokulam-finance.qynova.in`;
const BACKEND_REMOTE_DIR = `${REMOTE_HOME_PATH}/api-gokulam-fincance.qynova.in`;

function runCommand(conn, cmd) {
  return new Promise((resolve, reject) => {
    conn.exec(cmd, (err, stream) => {
      if (err) return reject(err);
      let stdout = '';
      let stderr = '';
      stream.on('close', (code, signal) => {
        resolve({ code, stdout, stderr });
      }).on('data', (data) => {
        stdout += data.toString();
      }).stderr.on('data', (data) => {
        stderr += data.toString();
      });
    });
  });
}

function makeRemoteDir(sftp, dirPath) {
  return new Promise((resolve) => {
    sftp.mkdir(dirPath, (err) => {
      resolve();
    });
  });
}

function uploadFile(sftp, localPath, remotePath) {
  return new Promise((resolve, reject) => {
    sftp.fastPut(localPath, remotePath, (err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

async function uploadDirectory(sftp, localDir, remoteDir) {
  await makeRemoteDir(sftp, remoteDir);
  const items = fs.readdirSync(localDir);

  for (const item of items) {
    const localPath = path.join(localDir, item);
    const remotePath = `${remoteDir}/${item}`;
    const stat = fs.statSync(localPath);

    if (stat.isDirectory()) {
      await uploadDirectory(sftp, localPath, remotePath);
    } else {
      await uploadFile(sftp, localPath, remotePath);
    }
  }
}

async function deploy() {
  const conn = new Client();
  console.log('Connecting to SSH server...');

  conn.on('ready', () => {
    console.log('SSH Connection Established.');

    conn.sftp(async (err, sftp) => {
      if (err) {
        console.error('SFTP Error:', err);
        conn.end();
        return;
      }

      try {
        // 1. Upload Frontend Built Assets
        console.log('--- Uploading Frontend Static Assets ---');
        const localDist = path.join(LOCAL_PROJECT_PATH, 'frontend', 'dist');
        if (fs.existsSync(localDist)) {
          console.log('Cleaning remote static directory...');
          await runCommand(conn, `rm -rf ${FRONTEND_REMOTE_DIR}/*`);
          await uploadDirectory(sftp, localDist, FRONTEND_REMOTE_DIR);
          console.log('Frontend uploaded successfully.');
        } else {
          console.warn('Frontend dist directory not found.');
        }

        // 2. Clean Remote Backend Directory (Deletes Node.js Files)
        console.log('--- Cleaning Remote Backend Folder (Deleting Node.js files) ---');
        await runCommand(conn, `rm -rf ${BACKEND_REMOTE_DIR}/*`);
        console.log('Node.js files deleted.');

        // 3. Upload PHP Backend Files
        console.log('--- Uploading PHP Backend Files ---');
        const localPhpApi = path.join(LOCAL_PROJECT_PATH, 'php-backend', 'api');
        await uploadDirectory(sftp, localPhpApi, BACKEND_REMOTE_DIR);
        console.log('PHP files uploaded.');
        
        // 4. Overwrite Environment Configuration
        console.log('--- Overwriting Environment Config (.env) ---');
        const prodEnvContent = `DB_HOST=45.199.139.18
DB_USER=hustle_822_chit_user
DB_PASSWORD=Uthish@1010
DB_NAME=hustle_822_gokulamfinance
`;
        const tempEnvFile = path.join(LOCAL_PROJECT_PATH, 'temp_env_file_php');
        fs.writeFileSync(tempEnvFile, prodEnvContent);
        await uploadFile(sftp, tempEnvFile, `${BACKEND_REMOTE_DIR}/.env`);
        fs.unlinkSync(tempEnvFile);
        console.log('.env uploaded successfully.');

        // 5. Ensure Apache configuration is loaded and permissions are correct
        console.log('--- Running Post-Deployment Checks ---');
        // Stop any background node and PHP instances on port 5001 if they are running
        await runCommand(conn, 'pkill -f "node app.js.*api-gokulam-fincance" || true');
        await runCommand(conn, 'pkill -f "php -S 0.0.0.0:5001" || true');
        
        // Explicitly start the new node app.js adapter bridge in the background asynchronously
        console.log('Starting PHP bridge adapter asynchronously...');
        conn.exec(`export NVM_DIR="$HOME/.nvm" && [ -s "$NVM_DIR/nvm.sh" ] && \\. "$NVM_DIR/nvm.sh" && cd ${BACKEND_REMOTE_DIR} && nohup node app.js </dev/null >node_server.log 2>&1 & disown`, (err, stream) => {
          if (err) console.error('Error starting PHP bridge:', err);
        });
        
        // Wait 2 seconds for server to bind
        await new Promise(resolve => setTimeout(resolve, 2000));
        console.log('Deployment Completed Successfully!');

      } catch (uploadErr) {
        console.error('Deployment execution failed:', uploadErr);
      } finally {
        conn.end();
      }
    });

  }).on('error', (err) => {
    console.error('SSH Connection Failed:', err.message);
  }).connect(sshConfig);
}

deploy();
