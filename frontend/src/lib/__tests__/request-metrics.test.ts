/** @jest-environment node */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { routeClass, startRequestMetrics, statusClass } from '../request-metrics';
import { metricsRegistry } from '../server-metrics';

describe('routeClass', () => {
  it.each([
    ['/', {}, 'page'],
    ['/jobs/sales?page=2', {}, 'page'],
    ['/jobs', { rsc: '1' }, 'rsc'],
    ['/jobs?_rsc=abc', {}, 'rsc'],
    ['/api/proxy/v1/jobs', {}, 'bff'],
    ['/api/auth/login', {}, 'bff'],
    ['/api/track', {}, 'api'],
    ['/api/metrics', {}, 'internal'],
    ['/api/health', {}, 'internal'],
    ['/_next/static/chunks/a.js', {}, 'static'],
    ['/_next/image?url=x', {}, 'static'],
    ['/robots.txt', {}, 'static'],
    ['/jobs', { 'x-page-cache-fill': 'x' }, 'cache_fill'],
    ['/about', { 'x-agent-markdown-render': 'x' }, 'markdown_render'],
    ['/.well-known/search?q=python', {}, 'agent_search'],
  ])('%s %j → %s', (url, headers, cls) => {
    expect(routeClass(url, headers as http.IncomingHttpHeaders)).toBe(cls);
  });

  it('status classes', () => {
    expect([200, 304, 404, 503, 99].map(statusClass)).toEqual([
      '2xx',
      '3xx',
      '4xx',
      '5xx',
      'other',
    ]);
  });
});

describe('startRequestMetrics', () => {
  it('times every response by kind and status class', async () => {
    startRequestMetrics();
    startRequestMetrics(); // once per process
    const server = http.createServer((req, res) => {
      res.statusCode = req.url === '/missing' ? 404 : 200;
      res.end('ok');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    const hit = (path: string) =>
      new Promise<void>((r) =>
        http.get({ port, path, host: '127.0.0.1' }, (res) => res.resume().on('end', () => r())),
      );
    await hit('/jobs');
    await hit('/missing');
    await hit('/_next/static/a.js');
    await new Promise((r) => setTimeout(r, 20));
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));

    const text = await metricsRegistry().metrics();
    expect(text).toMatch(
      /frontend_http_request_duration_seconds_count\{route_class="page",status_class="2xx"\} 1/,
    );
    expect(text).toMatch(
      /frontend_http_request_duration_seconds_count\{route_class="page",status_class="4xx"\} 1/,
    );
    expect(text).toMatch(
      /frontend_http_request_duration_seconds_count\{route_class="static",status_class="2xx"\} 1/,
    );
    expect(text).toMatch(/frontend_page_cache_events\{event="hit"\} 0/);
  });
});
