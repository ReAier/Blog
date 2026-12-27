import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { isAbsolute } from 'node:path';
import { handler } from './dist/server/entry.mjs';

const token = process.env.BLOG_RENDER_TOKEN;
if (!process.send || !token || !isAbsolute(process.env.BLOG_RENDER_CONTENT_ROOT ?? '')) {
  throw new Error('The internal renderer must be launched by a publish worker.');
}
const expected = Buffer.from(`Bearer ${token}`);
const server = createServer((request, response) => {
  const auth = Buffer.from(request.headers.authorization ?? '');
  if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
    response.writeHead(403).end();
    return;
  }
  if (request.method !== 'GET' || !request.url?.startsWith('/') || request.url.startsWith('//') || /[?#\\]/.test(request.url)) {
    response.writeHead(404).end();
    return;
  }
  handler(request, response, (error) => {
    if (!response.headersSent) response.writeHead(error ? 500 : 404);
    response.end();
  });
});
server.listen(0, '127.0.0.1', () => process.send(server.address()));
process.once('disconnect', () => { server.closeAllConnections(); server.close(); });
