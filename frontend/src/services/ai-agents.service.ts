import api from '@/lib/api';
import type {
  AgentAgentsReport,
  AgentDiscoveryReport,
  AgentEventsExport,
  AgentEventsPage,
  AgentLive,
  AgentMarkdownReport,
  AgentMcpReport,
  AgentOverview,
  AgentSearchReport,
  AgentTrafficQuery,
} from '@/types/ai-agents';

/**
 * The AI agents dashboard (/api/v1/super-admin/ai-agents, 11 Dec 2026): what
 * AI agents ask of the site's search, Markdown copies, MCP server and
 * discovery files. Permission `analytics.agents`.
 */

interface Envelope<T> {
  status?: string;
  data: T;
}

const BASE = '/super-admin/ai-agents';

/** Query parameters without the empty ones */
const params = (q: object) =>
  Object.fromEntries(
    Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  );

async function read<T>(path: string, q: AgentTrafficQuery): Promise<T> {
  const { data } = await api.get<Envelope<T>>(`${BASE}${path}`, { params: params(q) });
  return data.data;
}

export const aiAgentsService = {
  overview: (q: AgentTrafficQuery) => read<AgentOverview>('/overview', q),
  search: (q: AgentTrafficQuery) => read<AgentSearchReport>('/search', q),
  markdown: (q: AgentTrafficQuery) => read<AgentMarkdownReport>('/markdown', q),
  mcp: (q: AgentTrafficQuery) => read<AgentMcpReport>('/mcp', q),
  discovery: (q: AgentTrafficQuery) => read<AgentDiscoveryReport>('/discovery', q),
  agents: (q: AgentTrafficQuery) => read<AgentAgentsReport>('/agents', q),
  live: (q: AgentTrafficQuery) => read<AgentLive>('/live', q),
  events: (q: AgentTrafficQuery) => read<AgentEventsPage>('/events', q),
  /** Every event the filters find (up to 10,000); in the audit trail as an export */
  exportEvents: (q: AgentTrafficQuery) => read<AgentEventsExport>('/events/export', q),
};
