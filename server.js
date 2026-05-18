const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || ROOT;
const STATE_PATH = path.join(DATA_DIR, 'shared-state.json');
const ADMIN_PATH = process.env.ADMIN_PATH || '/admin-panel';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const DEFAULT_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin1234';
const DEFAULT_ADMIN_HASH = sha256(DEFAULT_ADMIN_PASSWORD);

const defaults = {
  btn_started: 'false',
  btn_last_reset: '',
  btn_chat_log: '[]',
  btn_last_presser: '',
  btn_start_ts: '',
  btn_muted_users: '{}',
  btn_ca_address: '',
  btn_chat_cooldown: '8000',
  admin_password_hash: DEFAULT_ADMIN_HASH
};

function sha256(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

function sign(value) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('hex');
}

function getCookies(req) {
  return Object.fromEntries(String(req.headers.cookie || '').split(';').map(part => {
    const idx = part.indexOf('=');
    if (idx === -1) return ['', ''];
    return [part.slice(0, idx).trim(), decodeURIComponent(part.slice(idx + 1).trim())];
  }).filter(([key]) => key));
}

function isAdmin(req) {
  const token = getCookies(req).btn_admin_session;
  if (!token) return false;
  const [stamp, sig] = token.split('.');
  if (!stamp || !sig || sign(stamp) !== sig) return false;
  return Date.now() - Number(stamp) < 24 * 60 * 60 * 1000;
}

function readState() {
  try {
    return { ...defaults, ...JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')) };
  } catch {
    return { ...defaults };
  }
}

function writeState(next) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(next, null, 2));
}

let state = readState();

function sendJson(res, code, body) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(body));
}

function sendAdminRequired(res) {
  sendJson(res, 401, { error: 'Admin login required' });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function serveFile(res, filename) {
  const safePath = path.resolve(ROOT, filename);
  if (!safePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(safePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {});
    return;
  }

  if (url.pathname === '/api/state' && req.method === 'GET') {
    sendJson(res, 200, state);
    return;
  }

  if (url.pathname === '/api/state' && req.method === 'POST') {
    if (!isAdmin(req)) {
      sendAdminRequired(res);
      return;
    }
    try {
      const patch = JSON.parse(await readBody(req) || '{}');
      state = { ...state, ...patch };
      writeState(state);
      sendJson(res, 200, state);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  if (url.pathname === '/api/press' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req) || '{}');
      const name = String(body.name || 'Unknown').slice(0, 40);
      const now = Date.now();
      const msg = {
        name,
        text: 'pressed the button.',
        isPress: true,
        time: String(body.time || ''),
        id: body.id || now + Math.random()
      };
      const msgs = JSON.parse(state.btn_chat_log || '[]');
      msgs.push(msg);
      state = {
        ...state,
        btn_last_reset: String(now),
        btn_last_presser: name,
        btn_chat_log: JSON.stringify(msgs.slice(-80))
      };
      writeState(state);
      sendJson(res, 200, state);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  if (url.pathname === '/api/message' && req.method === 'POST') {
    try {
      const msg = JSON.parse(await readBody(req) || '{}');
      const msgs = JSON.parse(state.btn_chat_log || '[]');
      msgs.push({
        name: String(msg.name || 'Unknown').slice(0, 40),
        text: String(msg.text || '').slice(0, 160),
        isPress: Boolean(msg.isPress),
        time: String(msg.time || ''),
        id: msg.id || Date.now() + Math.random()
      });
      state = { ...state, btn_chat_log: JSON.stringify(msgs.slice(-80)) };
      writeState(state);
      sendJson(res, 200, state);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  if (url.pathname === '/api/admin-login' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req) || '{}');
      if (sha256(body.password || '') !== state.admin_password_hash) {
        sendJson(res, 403, { error: 'incorrect password' });
        return;
      }
      const stamp = String(Date.now());
      const token = `${stamp}.${sign(stamp)}`;
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': `btn_admin_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400`
      });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  if (url.pathname === '/api/admin-password' && req.method === 'POST') {
    if (!isAdmin(req)) {
      sendAdminRequired(res);
      return;
    }
    try {
      const body = JSON.parse(await readBody(req) || '{}');
      const next = String(body.password || '').trim();
      if (next.length < 4) {
        sendJson(res, 400, { error: 'At least 4 characters' });
        return;
      }
      state = { ...state, admin_password_hash: sha256(next) };
      writeState(state);
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  if (url.pathname === '/' || url.pathname === '/user') {
    serveFile(res, 'button-experiment (62).html');
    return;
  }

  if (url.pathname === ADMIN_PATH) {
    serveFile(res, 'admin__23_ (5).html');
    return;
  }

  const requested = decodeURIComponent(url.pathname.slice(1));
  if (requested.endsWith('.html') && requested !== 'admin__23_ (5).html') {
    serveFile(res, requested);
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, () => {
  console.log(`Button Experiment server running at http://localhost:${PORT}`);
  console.log(`User page:  http://localhost:${PORT}/user`);
  console.log(`Admin page: http://localhost:${PORT}${ADMIN_PATH}`);
  console.log(`Default admin password: ${DEFAULT_ADMIN_PASSWORD}`);
});
