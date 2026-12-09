import { llmsResponse } from '@/lib/llms/serve';

/** /llms-full.txt: the full guide to Hire Adda for AI assistants (lib/llms) */
export const GET = () => llmsResponse('llms-full.txt');

// Made per request from the live plans, counts and community switch, each cached on its own
// (lib/llms/serve.ts): a build has no API to read them from
export const dynamic = 'force-dynamic';
