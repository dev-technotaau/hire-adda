/**
 * The AI agents dashboard's tabs (11 Dec 2026), drawn with sample reports:
 * each renders its numbers, names and lists, and choosing an agent filters
 * to it. Charts draw nothing here (no layout in jsdom); their table views
 * still carry the numbers.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import Overview from '../Overview';
import Search from '../Search';
import Markdown from '../Markdown';
import Mcp from '../Mcp';
import Discovery from '../Discovery';
import Agents from '../Agents';
import Live from '../Live';
import type {
  AgentAgentsReport,
  AgentDiscoveryReport,
  AgentLive,
  AgentMarkdownReport,
  AgentMcpReport,
  AgentOverview,
  AgentPeriod,
  AgentSearchReport,
} from '@/types/ai-agents';

// recharts measures its box, which jsdom doesn't have
beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const period: AgentPeriod = {
  from: '2026-12-10T10:00:00.000Z',
  to: '2026-12-11T10:00:00.000Z',
  prevFrom: '2026-12-09T10:00:00.000Z',
  prevTo: '2026-12-10T10:00:00.000Z',
  bucket: 'hour',
};
const LAST = '2026-12-11T09:30:00.000Z';
const series = (keys: string[]) => ({
  keys,
  points: [
    { bucket: '2026-12-11T14:00', ...Object.fromEntries(keys.map((k, i) => [k, i + 2])) },
    { bucket: '2026-12-11T15:00', ...Object.fromEntries(keys.map((k, i) => [k, i + 5])) },
  ],
});
const latency = (key: string) => ({ key, p50: 120, p95: 480, count: 9 });
const agent = { agent: 'ChatGPT-User', kind: 'ai_assistant', n: 12, last: LAST };

describe('Overview', () => {
  const data: AgentOverview = {
    period,
    channels: {
      now: { search: 40, markdown: 120, mcp: 15, discovery: 6 },
      before: { search: 20, markdown: 100, mcp: 0, discovery: 6 },
    },
    health: {
      now: { total: 181, failed: 3, limited: 2, agents: 9 },
      before: { total: 126, failed: 1, limited: 0, agents: 5 },
    },
    tokens: {
      now: {
        pages: 100,
        htmlTokens: 900_000,
        markdownTokens: 60_000,
        saved: 840_000,
        reduction: 0.933,
      },
      before: {
        pages: 80,
        htmlTokens: 700_000,
        markdownTokens: 50_000,
        saved: 650_000,
        reduction: 0.928,
      },
    },
    latency: [latency('search'), latency('markdown')],
    series: series(['search', 'markdown', 'mcp', 'discovery']),
    outcomes: [
      { channel: 'search', outcome: 'answered', count: 30 },
      { channel: 'search', outcome: 'nothing_found', count: 10 },
      { channel: 'markdown', outcome: 'rendered', count: 70 },
      { channel: 'markdown', outcome: 'fallback', count: 2 },
    ],
    agents: [
      {
        agent: 'ChatGPT-User',
        kind: 'ai_assistant',
        total: 60,
        search: 30,
        markdown: 25,
        mcp: 5,
        discovery: 0,
        failed: 1,
        last: LAST,
      },
    ],
    kinds: [{ kind: 'ai_assistant', count: 60, agents: 2 }],
  };

  it('says every feature, the savings and the failures, and picks an agent', () => {
    const pick = jest.fn();
    const open = jest.fn();
    render(<Overview data={data} onPickAgent={pick} onOpenTab={open} />);
    expect(screen.getByText('Agent requests')).toBeInTheDocument();
    expect(screen.getByText('181')).toBeInTheDocument();
    expect(screen.getByText('Tokens saved by Markdown')).toBeInTheDocument();
    expect(screen.getByText('93% smaller than the HTML')).toBeInTheDocument();
    expect(screen.getByText('Our failures')).toBeInTheDocument();
    expect(screen.getAllByText('Answered').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Fell back to HTML').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'ChatGPT-User' }));
    expect(pick).toHaveBeenCalledWith('ChatGPT-User');
    fireEvent.click(screen.getAllByRole('button', { name: 'Open' })[1]);
    expect(open).toHaveBeenCalledWith('markdown');
  });
});

describe('Search', () => {
  const data: AgentSearchReport = {
    period,
    totals: {
      questions: 50,
      before: 25,
      answered: 30,
      nothingFound: 10,
      partial: 1,
      rateLimited: 2,
      badRequest: 4,
      unavailable: 1,
      docs: 6,
      agents: 4,
      distinctQuestions: 33,
      avgResults: 12.5,
    },
    series: series(['answered', 'nothing_found']),
    doors: [
      { key: 'well_known', count: 38 },
      { key: 'mcp', count: 12 },
    ],
    methods: [{ key: 'GET', count: 40 }],
    formats: [{ key: 'json', count: 10 }],
    limits: [
      { key: '10', count: 30 },
      { key: '50', count: 8 },
    ],
    results: [{ key: '6-10', count: 20 }],
    types: [{ key: 'jobs', count: 25 }],
    kinds: [{ key: 'job', count: 300 }],
    questions: [
      {
        question: 'python developer in pune',
        n: 9,
        avgResults: 14,
        nothing: 0,
        agents: 2,
        last: LAST,
      },
    ],
    nothingFound: [{ question: 'quantum chef in leh', n: 3, agents: 1, last: LAST }],
    latency: [latency('well_known'), latency('mcp')],
    apiCache: { hit: 15, checked: 40 },
    agents: [agent],
  };

  it('lists the questions, those that found nothing, the doors and the cache', () => {
    render(<Search data={data} onPickAgent={jest.fn()} />);
    expect(screen.getByText('python developer in pune')).toBeInTheDocument();
    expect(screen.getByText('quantum chef in leh')).toBeInTheDocument();
    expect(screen.getAllByText('/.well-known/search').length).toBeGreaterThan(0);
    expect(screen.getByText('38%')).toBeInTheDocument(); // the API cache: 15 of 40
    expect(screen.getByText('12.5')).toBeInTheDocument();
    // Jobs searched for, and jobs in the answers
    expect(screen.getAllByText('Jobs')).toHaveLength(2);
  });
});

describe('Markdown', () => {
  const data: AgentMarkdownReport = {
    period,
    totals: {
      requests: 120,
      before: 100,
      rendered: 50,
      cached: 40,
      notModified: 5,
      redirect: 3,
      errorPage: 2,
      rateLimited: 1,
      busy: 2,
      fallback: 4,
      notFound: 3,
      pages: 30,
      agents: 6,
    },
    tokens: {
      now: {
        pages: 90,
        htmlTokens: 800_000,
        markdownTokens: 50_000,
        saved: 750_000,
        reduction: 0.9375,
      },
      before: {
        pages: 70,
        htmlTokens: 600_000,
        markdownTokens: 40_000,
        saved: 560_000,
        reduction: 0.933,
      },
      series: [
        { bucket: '2026-12-11T14:00', htmlTokens: 400_000, markdownTokens: 25_000, pages: 45 },
        { bucket: '2026-12-11T15:00', htmlTokens: 400_000, markdownTokens: 25_000, pages: 45 },
      ],
    },
    series: series(['rendered', 'cached']),
    doors: [{ key: 'accept', count: 100 }],
    reasons: [{ outcome: 'fallback', reason: 'too_large', count: 4 }],
    pages: [
      {
        path: '/jobs/in/pune',
        count: 20,
        served: 18,
        fallbacks: 2,
        tokensSaved: 160_000,
        avgTokens: 900,
        agents: 3,
        last: LAST,
      },
    ],
    fallbackPages: [
      { path: '/huge-page', outcome: 'fallback', reason: 'too_large', count: 4, last: LAST },
    ],
    statuses: [{ key: '200', count: 90 }],
    sizes: [{ key: '500-2k', count: 60 }],
    latency: [latency('rendered'), latency('cached')],
    agents: [agent],
  };

  it('says the savings, the kept copies, every fallback with why, and the pages', () => {
    render(<Markdown data={data} onPickAgent={jest.fn()} />);
    expect(screen.getByText('94% smaller')).toBeInTheDocument();
    expect(screen.getByText('/jobs/in/pune')).toBeInTheDocument();
    expect(screen.getByText('/huge-page')).toBeInTheDocument();
    expect(screen.getAllByText('Page over 6 MiB').length).toBeGreaterThan(0);
    expect(screen.getByText('Accept: text/markdown')).toBeInTheDocument();
    expect(screen.getByText('44%')).toBeInTheDocument(); // kept copies: 40 of 90 served
  });
});

describe('MCP', () => {
  const data: AgentMcpReport = {
    period,
    totals: {
      requests: 30,
      before: 10,
      ok: 24,
      rpcError: 2,
      toolError: 1,
      notification: 2,
      refused: 0,
      badRequest: 1,
      internalError: 0,
      toolCalls: 12,
      clients: 2,
      agents: 2,
    },
    methods: [{ method: 'tools/call', count: 12, errors: 1, p50: 300, p95: 1200 }],
    series: series(['initialize', 'tools/call']),
    tools: [{ tool: 'search', count: 8, toolErrors: 1, rpcErrors: 0, p50: 250, p95: 900 }],
    rpcCodes: [{ key: '-32601', count: 2 }],
    clients: [{ client: 'claude-ai', version: '0.1.0', count: 10, agents: 1, last: LAST }],
    protocols: [{ key: '2025-06-18', count: 20 }],
    outcomes: [{ key: 'ok', count: 24 }],
    statuses: [{ key: '200', count: 28 }],
    agents: [agent],
  };

  it('lists the methods, tools, clients, versions and errors by name', () => {
    render(<Mcp data={data} onPickAgent={jest.fn()} />);
    expect(screen.getAllByText('tools/call').length).toBeGreaterThan(0);
    expect(screen.getByText('claude-ai')).toBeInTheDocument();
    expect(screen.getByText('2025-06-18')).toBeInTheDocument();
    expect(screen.getByText('Method not found (-32601)')).toBeInTheDocument();
    expect(screen.getByText('1.2 s')).toBeInTheDocument();
  });
});

describe('Discovery', () => {
  const data: AgentDiscoveryReport = {
    period,
    totals: { requests: 9, before: 3, agents: 3 },
    files: [{ file: 'llms.txt', count: 6, notModified: 1, agents: 3, last: LAST }],
    series: series(['llms.txt']),
    agentFiles: [{ agent: 'GPTBot', kind: 'ai_training', file: 'llms.txt', count: 4, last: LAST }],
    statuses: [{ key: '200', count: 9 }],
  };

  it('lists the files and who read them', () => {
    render(<Discovery data={data} />);
    expect(screen.getAllByText('/llms.txt').length).toBeGreaterThan(0);
    expect(screen.getByText('GPTBot')).toBeInTheDocument();
    expect(screen.getByText('1 of 7')).toBeInTheDocument();
  });
});

describe('Agents', () => {
  const data: AgentAgentsReport = {
    period,
    agents: [
      {
        agent: 'ClaudeBot',
        kind: 'ai_training',
        total: 70,
        search: 0,
        markdown: 70,
        mcp: 0,
        discovery: 0,
        failed: 0,
        rateLimited: 0,
        tokensSaved: 520_000,
        first: LAST,
        last: LAST,
        userAgents: [{ userAgent: 'Mozilla/5.0 (compatible; ClaudeBot/1.0)', count: 70 }],
      },
    ],
    kinds: [{ kind: 'ai_training', count: 70, agents: 1 }],
    weekHour: [{ dow: 4, hour: 14, count: 70 }],
    series: series(['ClaudeBot']),
  };

  it('lists every agent with its kind and user agent, and picks one', () => {
    const pick = jest.fn();
    render(<Agents data={data} onPickAgent={pick} />);
    const tables = screen.getAllByRole('table');
    const table = tables[tables.length - 1];
    expect(within(table).getByText('Mozilla/5.0 (compatible; ClaudeBot/1.0)')).toBeInTheDocument();
    expect(screen.getAllByText('AI training crawler').length).toBeGreaterThan(0);
    fireEvent.click(within(table).getByRole('button', { name: 'ClaudeBot' }));
    expect(pick).toHaveBeenCalledWith('ClaudeBot');
  });
});

describe('Live', () => {
  const data: AgentLive = {
    since: '2026-12-11T09:00:00.000Z',
    lastHour: 42,
    lastFiveMinutes: 7,
    series: {
      keys: ['search', 'markdown', 'mcp', 'discovery'],
      points: [{ bucket: '14:59', search: 1, markdown: 3, mcp: 0, discovery: 0 }],
    },
    latest: [
      {
        id: '1',
        at: LAST,
        channel: 'search',
        door: 'well_known',
        method: 'GET',
        outcome: 'answered',
        reason: null,
        status: 200,
        agent: 'ChatGPT-User',
        agentKind: 'ai_assistant',
        userAgent: null,
        path: null,
        question: 'sales jobs in delhi',
        format: 'markdown',
        types: [],
        limit: 10,
        results: 10,
        resultKinds: null,
        tool: null,
        client: null,
        clientVersion: null,
        protocol: null,
        rpcCode: null,
        htmlBytes: null,
        markdownBytes: null,
        tokens: null,
        cache: null,
        durationMs: 210,
      },
    ],
  };

  it('says the last hour and the newest events, and pauses', () => {
    const toggle = jest.fn();
    render(<Live data={data} paused={false} onTogglePause={toggle} updatedAt={Date.now()} />);
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('sales jobs in delhi')).toBeInTheDocument();
    const busiest = screen.getByText('Busiest feature').parentElement as HTMLElement;
    expect(within(busiest).getByText('Pages as Markdown')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Pause/ }));
    expect(toggle).toHaveBeenCalled();
  });
});
