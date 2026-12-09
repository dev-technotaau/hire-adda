import { llmsResponse } from '@/lib/llms/serve';

/** /llms.txt (llmstxt.org): the short guide to Hire Adda for AI assistants (lib/llms) */
export const GET = () => llmsResponse('llms.txt');

// Made per request from the live plans, counts and community switch, each cached on its own
// (lib/llms/serve.ts): a build has no API to read them from
export const dynamic = 'force-dynamic';
