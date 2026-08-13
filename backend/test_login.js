const http = require('https');

function post(url, data) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const body = JSON.stringify(data);
    const req = http.request({
      hostname: urlObj.hostname,
      path: urlObj.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (res) => {
      let responseBody = '';
      res.on('data', chunk => responseBody += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(responseBody) });
        } catch (e) {
          resolve({ status: res.statusCode, body: responseBody });
        }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function get(url, token) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const req = http.request({
      hostname: urlObj.hostname,
      path: urlObj.pathname + urlObj.search,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`
      }
    }, (res) => {
      let responseBody = '';
      res.on('data', chunk => responseBody += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(responseBody) });
        } catch (e) {
          resolve({ status: res.statusCode, body: responseBody });
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function run() {
  console.log('Starting...');
  const api = 'https://api.gokulfinance.qynova.in/api';
  try {
    console.log('Logging in...');
    const res = await post(`${api}/auth/login`, { username: 'gokulfin', password: 'gokul@2026' });
    console.log('Login response status:', res.status);
    if (res.status === 200 && res.body && res.body.token) {
      const token = res.body.token;
      console.log('Fetching customers...');
      const custRes = await get(`${api}/customers`, token);
      console.log('Customers response status:', custRes.status);
      if (custRes.status === 200) {
        const customers = custRes.body;
        console.log(`Fetched ${customers.length} customers.`);
        
        // 1. By both name & mobile
        const byBoth = {};
        // 2. By mobile only
        const byMobile = {};
        // 3. By name only
        const byName = {};

        customers.forEach(c => {
          const nameClean = (c.name || '').trim().toLowerCase();
          const mobileClean = (c.mobile || '').trim();

          const keyBoth = `${nameClean}_${mobileClean}`;
          if (!byBoth[keyBoth]) byBoth[keyBoth] = [];
          byBoth[keyBoth].push(c);

          if (mobileClean) {
            if (!byMobile[mobileClean]) byMobile[mobileClean] = [];
            byMobile[mobileClean].push(c);
          }

          if (nameClean) {
            if (!byName[nameClean]) byName[nameClean] = [];
            byName[nameClean].push(c);
          }
        });

        console.log('=== DUPLICATE BY BOTH NAME & MOBILE ===');
        let bothCount = 0;
        Object.keys(byBoth).forEach(k => {
          if (byBoth[k].length > 1) {
            bothCount++;
            console.log(`- ${byBoth[k][0].name} (${byBoth[k][0].mobile}):`);
            byBoth[k].forEach(c => console.log(`    Code: ${c.customer_code}, ID: ${c.id}`));
          }
        });

        console.log('\n=== DUPLICATE BY MOBILE ONLY ===');
        let mobileCount = 0;
        Object.keys(byMobile).forEach(m => {
          if (byMobile[m].length > 1) {
            mobileCount++;
            console.log(`- Mobile: ${m}`);
            byMobile[m].forEach(c => console.log(`    Name: ${c.name}, Code: ${c.customer_code}, ID: ${c.id}`));
          }
        });

        console.log('\n=== DUPLICATE BY NAME ONLY ===');
        let nameCount = 0;
        Object.keys(byName).forEach(n => {
          if (byName[n].length > 1) {
            nameCount++;
            console.log(`- Name: ${byName[n][0].name}`);
            byName[n].forEach(c => console.log(`    Mobile: ${c.mobile}, Code: ${c.customer_code}, ID: ${c.id}`));
          }
        });
      }
    } else {
      console.log('Login failed:', res.body);
    }
  } catch (e) {
    console.error('Error in script:', e);
  }
  process.exit(0);
}

run();
