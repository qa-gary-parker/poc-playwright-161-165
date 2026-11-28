// A stand-in for a shared test environment: it counts the tests in flight and holds one settings value and a key-value store.
import { createServer } from 'node:http';

const port = Number(process.argv[2]);
let inflight = 0;
let settings = '';
const records = new Map();

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const key = url.searchParams.get('key');
  const value = url.searchParams.get('value');
  const reply = (body) => res.end(JSON.stringify(body));
  switch (url.pathname) {
    case '/enter': return reply({ inflight: ++inflight });
    case '/leave': return reply({ inflight: --inflight });
    case '/inflight': return reply({ inflight });
    case '/settings': if (value !== null) settings = value; return reply({ value: settings });
    case '/record': if (value !== null) records.set(key, value); return reply({ value: records.get(key) ?? null });
    case '/delete': records.delete(key); return reply({});
    default: return reply({ ok: true });
  }
}).listen(port, '127.0.0.1');
