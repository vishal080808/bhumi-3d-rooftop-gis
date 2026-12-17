import http from 'node:http';
import { handleTariffHttpRequest, readDotEnv } from './tariffService.mjs';

const env = readDotEnv(process.cwd());
const PORT = Number(process.env.TARIFF_PORT || env.TARIFF_PORT || 3001);

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const urlPath = (req.url || '').split('?')[0];
  if (urlPath === '/api/tariff') {
    await handleTariffHttpRequest(req, res, env);
    return;
  }

  res.statusCode = 404;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ ok: false, error: 'Not found' }));
});

server.listen(PORT, () => {
  console.log(`Bhumi 3D Tariff API listening on http://localhost:${PORT}/api/tariff`);
});
