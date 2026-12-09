/**
 * Our API catalog (RFC 9727, 8 Dec 2026): /.well-known/api-catalog, a linkset
 * (RFC 9264) of every public API we offer, each with its documentation, for
 * machines to discover them. proxy.ts answers it (lib/api-catalog-response.ts;
 * a route under the dot-folder isn't one Next.js can be relied on to serve).
 *
 * - GET: the catalog, as application/linkset+json with the RFC's profile.
 * - HEAD: its headers, with Link rel="api-catalog" (RFC 9727 section 2).
 * - Every page names it too: <link rel="api-catalog"> (components/seo/
 *   AgentMetaTags.tsx), and the search's answers carry it in their Link.
 * - The API host's own /.well-known/api-catalog redirects here (backend
 *   app.ts, RFC 9727 section 5.1).
 *
 * The APIs: the search for AI agents, our MCP server (9 Dec 2026, with its
 * server card), the integrations API (an employer's key) and the partner
 * push API (a partner's key). Each has its documentation page, and each but
 * the MCP server an OpenAPI 3.1 description (9 Dec 2026 for the two on the
 * API host, made from the API's own checks: backend utils/openapi.ts). Their
 * documentation pages read their addresses from here. Nothing here loads
 * anything server-only: the crash page's tags read it in a browser.
 */
import { MCP_PATH, MCP_SERVER_CARD_PATH } from '@/lib/agent/mcp/protocol';
import { AGENT_DOCS_PATH, AGENT_SEARCH_PATH, siteOrigin } from '@/lib/agent/site';

export const API_CATALOG_PATH = '/.well-known/api-catalog';

/** The profile RFC 9727 gives an API catalog's linkset */
export const API_CATALOG_PROFILE = 'https://www.rfc-editor.org/info/rfc9727';

export const API_CATALOG_TYPE = `application/linkset+json; profile="${API_CATALOG_PROFILE}"`;

/** The search for AI agents, described for machines (OpenAPI 3.1) */
export const SEARCH_OPENAPI_PATH = '/developers/agents/openapi.json';
export const OPENAPI_TYPE = 'application/vnd.oai.openapi+json;version=3.1';

/** The integrations API: an employer's own systems read its jobs and applications (/developers/api) */
export const INTEGRATIONS_API = 'https://api.hireadda.in/api/v1/integrations';
/** The partner push API: partners send jobs to us (/employers/feeds) */
export const PARTNER_API = 'https://api.hireadda.in/api/v1/partner';
/** Their OpenAPI descriptions, which the API serves itself (no key needed) */
export const INTEGRATIONS_OPENAPI = `${INTEGRATIONS_API}/openapi.json`;
export const PARTNER_OPENAPI = `${PARTNER_API}/openapi.json`;
/** An MCP server card (SEP-2127) */
export const MCP_SERVER_CARD_TYPE = 'application/mcp-server-card+json';

interface Link {
  href: string;
  type?: string;
  title?: string;
}

type LinkContext = { anchor: string } & Record<string, string | Link[]>;

/** The catalog: one context listing every API, then each API with its documentation */
export function apiCatalog(origin: string = siteOrigin()): { linkset: LinkContext[] } {
  const search = `${origin}${AGENT_SEARCH_PATH}`;
  const mcp = `${origin}${MCP_PATH}`;
  const html = (href: string, title: string): Link => ({ href, type: 'text/html', title });
  const openApi = (href: string, title: string): Link => ({ href, type: OPENAPI_TYPE, title });
  return {
    linkset: [
      {
        anchor: `${origin}${API_CATALOG_PATH}`,
        item: [
          { href: search, title: 'Search for AI agents' },
          { href: mcp, title: 'MCP server' },
          { href: INTEGRATIONS_API, title: 'Integrations API' },
          { href: PARTNER_API, title: 'Partner push API' },
        ],
      },
      {
        anchor: search,
        'service-desc': [
          openApi(`${origin}${SEARCH_OPENAPI_PATH}`, 'Search for AI agents (OpenAPI)'),
        ],
        'service-doc': [
          html(`${origin}${AGENT_DOCS_PATH}`, 'Search, Markdown and MCP for AI agents'),
        ],
      },
      {
        anchor: mcp,
        'service-desc': [
          {
            href: `${origin}${MCP_SERVER_CARD_PATH}`,
            type: MCP_SERVER_CARD_TYPE,
            title: 'MCP server card',
          },
        ],
        'service-doc': [html(`${origin}${AGENT_DOCS_PATH}#mcp`, 'MCP server')],
      },
      {
        anchor: INTEGRATIONS_API,
        'service-desc': [openApi(INTEGRATIONS_OPENAPI, 'Integrations API (OpenAPI)')],
        'service-doc': [html(`${origin}/developers/api`, 'Integrations API')],
      },
      {
        anchor: PARTNER_API,
        'service-desc': [openApi(PARTNER_OPENAPI, 'Partner push API (OpenAPI)')],
        'service-doc': [html(`${origin}/employers/feeds`, 'Job feeds and the push API')],
      },
    ],
  };
}

/** The Link that names the catalog (RFC 9727 section 3) */
export const apiCatalogLink = (origin: string = siteOrigin()) =>
  `<${origin}${API_CATALOG_PATH}>; rel="api-catalog"`;
