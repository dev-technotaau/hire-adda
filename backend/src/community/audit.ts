import type { AuditChanges } from '../audit/diff';
import { AuditService } from '../services/audit.service';
import type { Actor } from './access';
import type { Issue } from './check';
import { maskText } from './contact-text';

export type { Actor };

/**
 * The audit log entry for something staff did to the community feed: one for
 * each post, bulk actions included. It says what happened, never a post's
 * words or contact details (the post's own history has those), so removing
 * someone's details from a post removes them everywhere. That includes its
 * labels and publisher, which can be a person. Nobody can change an entry
 * later, so a number or email typed in a reason is hidden. The address and
 * browser come from the request's own context (audit/context.ts).
 *
 * `audit/code-scan.ts` reads the action from each call's first argument.
 */
export function communityAudit(
  action: string,
  entry: {
    actor: Actor;
    entity?:
      | 'CommunityPost'
      | 'CommunityMedia'
      | 'CommunityReport'
      | 'CommunityPublisher'
      | 'CommunityImport'
      | 'CommunityBlockedContact'
      | 'SystemConfig';
    entityId: string | null;
    details?: Record<string, unknown>;
    changes?: AuditChanges | null;
    reason?: string | null;
  }
): Promise<void> {
  return AuditService.log({
    action,
    entity: entry.entity ?? 'CommunityPost',
    entityId: entry.entityId,
    performedBy: entry.actor.id,
    details: entry.details,
    changes: entry.changes ?? undefined,
    reason: entry.reason ? maskText(entry.reason) : undefined,
  });
}

/**
 * Why an attempt was refused, for its entry: codes alone, because a message
 * can quote the post ("“98765” isn’t a complete phone number").
 */
export function refusalCodes(err: unknown): string {
  const { code, details } = (err ?? {}) as { code?: unknown; details?: unknown };
  if (typeof code !== 'string') return 'ERROR';
  if (code !== 'COMMUNITY_CHECKS' || !Array.isArray(details)) return code;
  return `${code}: ${[...new Set((details as Issue[]).map((issue) => issue.code))].join(', ')}`;
}

/** What's said of a post in its entries */
export const postLabel = (post: { number: number; type: string }) => ({
  post: `CF-${post.number}`,
  type: post.type,
});
