'use client';

/**
 * AI agents (11 Dec 2026): what AI agents ask of the site's agent features,
 * from the website's own records of every request (lib/agent/traffic.ts;
 * backend src/agent-traffic). The features:
 * - search for agents (/.well-known/search and the MCP search tool);
 * - pages as Markdown (Accept: text/markdown, .md addresses, MCP read_page);
 * - the MCP server (/mcp);
 * - the discovery files (llms.txt, the catalogs, the MCP server card…).
 *
 * The tabs:
 * - Overview: every feature against the period before.
 * - One tab for each feature.
 * - Agents: who asked, and when.
 * - Live: the last hour, refreshed every 15 seconds.
 * - Events: every event, in full, with an export.
 *
 * The period, an agent and a kind of agent filter every tab. Permission
 * `analytics.agents`. Reading the events and exporting them are in the audit
 * trail. Docs for agents: /developers/agents.
 */

import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, RefreshCw, X } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Button from '@/components/ui/Button';
import Tabs from '@/components/ui/Tabs';
import Select from '@/components/ui/Select';
import DateRangeFilter from '@/components/ui/DateRangeFilter';
import Overview from '@/components/super-admin/ai-agents/Overview';
import Search from '@/components/super-admin/ai-agents/Search';
import Markdown from '@/components/super-admin/ai-agents/Markdown';
import Mcp from '@/components/super-admin/ai-agents/Mcp';
import Discovery from '@/components/super-admin/ai-agents/Discovery';
import Agents from '@/components/super-admin/ai-agents/Agents';
import Live from '@/components/super-admin/ai-agents/Live';
import Events from '@/components/super-admin/ai-agents/Events';
import { Failed, Loading } from '@/components/super-admin/ai-agents/parts';
import { KIND_LABEL } from '@/components/super-admin/ai-agents/labels';
import { KNOWN_AGENT_NAMES } from '@/lib/agent/agents';
import { LIMIT_DEFAULT, LIMIT_MAX, QUESTIONS_PER_MINUTE } from '@/lib/agent/search/request';
import { AGENT_DOCS_PATH } from '@/lib/agent/site';
import { PERM } from '@/constants/permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { aiAgentsService } from '@/services/ai-agents.service';
import type { AgentChannel, AgentTrafficQuery } from '@/types/ai-agents';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'search', label: 'Search' },
  { key: 'markdown', label: 'Pages as Markdown' },
  { key: 'mcp', label: 'MCP server' },
  { key: 'discovery', label: 'Discovery files' },
  { key: 'agents', label: 'Agents' },
  { key: 'live', label: 'Live' },
  { key: 'events', label: 'Events' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const PERIODS = [
  { value: '1', label: 'Last 24 hours' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 3 months' },
  { value: 'custom', label: 'Choose dates' },
];

const KIND_OPTIONS = [
  { value: 'all', label: 'Every kind of agent' },
  ...Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })),
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** The last so many days, up to now (to the minute) */
function lastDays(days: string): { from: string; to: string } {
  const to = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  return {
    from: new Date(to.getTime() - Number(days) * DAY_MS).toISOString(),
    to: to.toISOString(),
  };
}

export default function AiAgentsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useUrlParam<TabKey>(
    'tab',
    'overview',
    TABS.map((t) => t.key),
  );
  const [agent, setAgent] = useUrlParam<string>('agent', 'all');
  const [kind, setKind] = useUrlParam<string>(
    'kind',
    'all',
    KIND_OPTIONS.map((k) => k.value),
  );
  const [period, setPeriod] = useState('7');
  const [presetRange, setPresetRange] = useState(() => lastDays('7'));
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [livePaused, setLivePaused] = useState(false);

  const range =
    period === 'custom'
      ? {
          from: customFrom ? new Date(`${customFrom}T00:00:00`).toISOString() : undefined,
          to: customTo ? new Date(`${customTo}T23:59:59.999`).toISOString() : undefined,
        }
      : presetRange;
  const query: AgentTrafficQuery = {
    ...range,
    ...(agent !== 'all' ? { agent } : {}),
    ...(kind !== 'all' ? { kind } : {}),
  };

  const choosePeriod = (value: string) => {
    setPeriod(value);
    if (value !== 'custom') setPresetRange(lastDays(value));
  };
  /** Up to now again: the preset period moves on, every report is asked afresh */
  const refresh = () => {
    if (period !== 'custom') setPresetRange(lastDays(period));
    void queryClient.invalidateQueries({ queryKey: ['ai-agents'] });
  };
  /** One agent everywhere (a name chosen in any list) */
  const pickAgent = (name: string) => setAgent(name);

  const report = <T,>(name: TabKey, fn: (q: AgentTrafficQuery) => Promise<T>) => ({
    queryKey: ['ai-agents', name, query],
    queryFn: () => fn(query),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    enabled: tab === name,
  });
  const overview = useQuery(report('overview', aiAgentsService.overview));
  const search = useQuery(report('search', aiAgentsService.search));
  const markdown = useQuery(report('markdown', aiAgentsService.markdown));
  const mcp = useQuery(report('mcp', aiAgentsService.mcp));
  const discovery = useQuery(report('discovery', aiAgentsService.discovery));
  const agents = useQuery(report('agents', aiAgentsService.agents));
  const live = useQuery({
    queryKey: ['ai-agents', 'live', agent, kind],
    queryFn: () => aiAgentsService.live(query),
    enabled: tab === 'live',
    refetchInterval: tab === 'live' && !livePaused ? 15_000 : false,
    placeholderData: keepPreviousData,
  });

  // The agent filter: every agent known by name, and whichever is chosen now
  const agentOptions = useMemo(() => {
    const names = new Set<string>([...KNOWN_AGENT_NAMES, 'Browser', 'node', 'Unknown']);
    if (agent !== 'all') names.add(agent);
    return [
      { value: 'all', label: 'Every agent' },
      ...[...names].sort((a, b) => a.localeCompare(b)).map((n) => ({ value: n, label: n })),
    ];
  }, [agent]);

  const active = { overview, search, markdown, mcp, discovery, agents, live }[
    tab as Exclude<TabKey, 'events'>
  ];
  const updatedAt = active?.dataUpdatedAt ?? 0;

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.ANALYTICS_AGENTS}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
              <Bot className="h-6 w-6 text-[var(--primary)]" aria-hidden="true" />
              AI agents
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
              What AI agents ask of the site: search for agents, pages as Markdown, the MCP server
              and the discovery files. Who asked, how it went, what it saved, and every request in
              full. Search allows {QUESTIONS_PER_MINUTE} questions a minute from one address and up
              to {LIMIT_MAX} results an answer ({LIMIT_DEFAULT} when not asked).{' '}
              <a
                href={AGENT_DOCS_PATH}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--primary)] hover:underline"
              >
                The docs agents read
              </a>
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Select
              options={PERIODS}
              value={period}
              onChange={choosePeriod}
              clearable={false}
              className="w-44"
            />
            {period === 'custom' && (
              <DateRangeFilter
                from={customFrom}
                to={customTo}
                onFromChange={setCustomFrom}
                onToChange={setCustomTo}
                fromLabel="From"
                toLabel="Until"
                inputSize="md"
              />
            )}
            <Select
              options={agentOptions}
              value={agent}
              onChange={(v) => setAgent(v || 'all')}
              clearable={false}
              searchable
              className="w-52"
            />
            <Select
              options={KIND_OPTIONS}
              value={kind}
              onChange={(v) => setKind(v || 'all')}
              clearable={false}
              className="w-52"
            />
            <Button
              variant="outline"
              onClick={refresh}
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            >
              Refresh
            </Button>
          </div>
        </div>

        {(agent !== 'all' || kind !== 'all' || updatedAt > 0) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {agent !== 'all' && (
              <button
                type="button"
                onClick={() => setAgent('all')}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-white px-2.5 py-1 text-[var(--text)] hover:bg-[var(--bg-secondary)]"
              >
                Agent: {agent} <X className="h-3 w-3" aria-hidden="true" />
                <span className="sr-only">Remove</span>
              </button>
            )}
            {kind !== 'all' && (
              <button
                type="button"
                onClick={() => setKind('all')}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-white px-2.5 py-1 text-[var(--text)] hover:bg-[var(--bg-secondary)]"
              >
                Kind: {KIND_LABEL[kind] ?? kind} <X className="h-3 w-3" aria-hidden="true" />
                <span className="sr-only">Remove</span>
              </button>
            )}
            {updatedAt > 0 && tab !== 'live' && (
              <span className="text-[var(--text-muted)]">
                Updated {new Date(updatedAt).toLocaleTimeString('en-IN')} · reports are kept a
                minute
              </span>
            )}
          </div>
        )}

        <Tabs tabs={[...TABS]} activeTab={tab} onChange={(k) => setTab(k as TabKey)} />

        {tab === 'overview' &&
          (overview.isLoading ? (
            <Loading />
          ) : overview.isError || !overview.data ? (
            <Failed />
          ) : (
            <Overview
              data={overview.data}
              onPickAgent={pickAgent}
              onOpenTab={(c: AgentChannel) => setTab(c)}
            />
          ))}
        {tab === 'search' &&
          (search.isLoading ? (
            <Loading />
          ) : search.isError || !search.data ? (
            <Failed />
          ) : (
            <Search data={search.data} onPickAgent={pickAgent} />
          ))}
        {tab === 'markdown' &&
          (markdown.isLoading ? (
            <Loading />
          ) : markdown.isError || !markdown.data ? (
            <Failed />
          ) : (
            <Markdown data={markdown.data} onPickAgent={pickAgent} />
          ))}
        {tab === 'mcp' &&
          (mcp.isLoading ? (
            <Loading />
          ) : mcp.isError || !mcp.data ? (
            <Failed />
          ) : (
            <Mcp data={mcp.data} onPickAgent={pickAgent} />
          ))}
        {tab === 'discovery' &&
          (discovery.isLoading ? (
            <Loading />
          ) : discovery.isError || !discovery.data ? (
            <Failed />
          ) : (
            <Discovery data={discovery.data} />
          ))}
        {tab === 'agents' &&
          (agents.isLoading ? (
            <Loading />
          ) : agents.isError || !agents.data ? (
            <Failed />
          ) : (
            <Agents data={agents.data} onPickAgent={pickAgent} />
          ))}
        {tab === 'live' &&
          (live.isLoading ? (
            <Loading />
          ) : live.isError || !live.data ? (
            <Failed />
          ) : (
            <Live
              data={live.data}
              paused={livePaused}
              onTogglePause={() => setLivePaused((p) => !p)}
              updatedAt={live.dataUpdatedAt}
            />
          ))}
        {tab === 'events' && <Events base={query} />}
      </div>
    </DashboardLayout>
  );
}
