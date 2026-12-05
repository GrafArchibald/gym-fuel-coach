import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_PATH = path.join(__dirname, 'trainingsplan.html');
const PLAN_PATH = path.join(__dirname, 'ruben_plan.json');
const PORT = Number(process.env.PORT || 5176);

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && (req.url === '/' || req.url?.startsWith('/?'))) {
    const html = fs.readFileSync(HTML_PATH, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }

  if (req.method === 'GET' && req.url === '/api/plan') {
    const json = fs.existsSync(PLAN_PATH) ? fs.readFileSync(PLAN_PATH, 'utf8') : '{}';
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(json);
    return;
  }

  if (req.method === 'POST' && req.url === '/api/plan') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) req.destroy();
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        if (!parsed || !Array.isArray(parsed.days)) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'Invalid plan payload' }));
          return;
        }
        fs.writeFileSync(PLAN_PATH, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: String(err) }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Trainingsplan-Editor läuft auf http://127.0.0.1:${PORT}`);
});
