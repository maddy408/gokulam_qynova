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
      if (item === 'node_modules' || item === '.git' || item === 'dist' || item === '.github') {
        continue;
      }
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
          console.warn('Frontend dist directory not found. Did you run npm run build?');
        }

        // 2. Upload Backend Source Code
        console.log('--- Uploading Backend Files ---');
        const localBackend = path.join(LOCAL_PROJECT_PATH, 'backend');
        await uploadDirectory(sftp, localBackend, BACKEND_REMOTE_DIR);
        
        console.log('Overwriting remote backend environment configs...');
        const prodEnvContent = `PORT=5001
DB_HOST=45.199.139.18
DB_USER=hustle_822_chit_user
DB_PASSWORD=Uthish@1010
DB_NAME=hustle_822_gokulamfinance
JWT_SECRET=gokulam_finance_jwt_secret_key_1010
NODE_ENV=production
`;
        const tempEnvFile = path.join(LOCAL_PROJECT_PATH, 'temp_env_file');
        fs.writeFileSync(tempEnvFile, prodEnvContent);
        await uploadFile(sftp, tempEnvFile, `${BACKEND_REMOTE_DIR}/.env`);
        fs.unlinkSync(tempEnvFile);
        console.log('Backend uploaded successfully.');

        // 3. Install Remote Dependencies
        console.log('--- Installing Production Node Modules Remote ---');
        const installRes = await runCommand(
          conn,
          `export NVM_DIR="$HOME/.nvm" && [ -s "$NVM_DIR/nvm.sh" ] && \\. "$NVM_DIR/nvm.sh" && cd ${BACKEND_REMOTE_DIR} && npm install --omit=dev`
        );
        console.log('STDOUT:', installRes.stdout);
        console.log('STDERR:', installRes.stderr);

        // 4. Restart Application
        console.log('--- Restarting Application ---');
        // Kill existing background node process for gokulam (so the daemon restarts it using new code)
        const killCmd = 'pkill -f "node app.js.*api-gokulam-fincance" || true';
        await runCommand(conn, killCmd);
        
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
