import type { Request, Response, NextFunction } from 'express';
import { AuditService } from '../services/audit.service';
import type { AuditChanges } from '../audit/diff';
import { redactRequestBody } from '../audit/redact';
import { capturable, changesSince, snapshot, type Snapshot } from '../audit/capture';
import logger from '../config/logger';
import { redis } from '../config/redis';

/** Route parameters and query values that are secrets: never an entity id, never kept in clear. */
const SECRET_PARAMS = new Set(['token', 'secret', 'otp', 'password', 'signature', 'code']);
// OAuth callbacks carry the provider's one-time `code` and the `state` that guards it
const SECRET_QUERY =
  /([?&](?:token|secret|otp|password|signature|code|state|access_token|id_token|api_key)=)[^&#]*/gi;

/** Requests that can change the record they name (audit/capture.ts) */
const CHANGING = new Set(['PATCH', 'PUT', 'POST', 'DELETE']);

/** The most of a request body an entry keeps: a bulk upload or a partner's batch is summed up. */
const MAX_BODY_CHARS = 8_000;

function boundedBody(body: unknown): unknown {
  if (body === undefined || body === null) return body;
  let size: number;
  try {
    size = JSON.stringify(body).length;
  } catch {
    return { omitted: 'not JSON' };
  }
  if (size <= MAX_BODY_CHARS) return body;
  const top = body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : [];
  return {
    omitted: `${size} characters, more than an entry keeps`,
    ...(Array.isArray(body) ? { items: body.length } : { keys: top.slice(0, 50) }),
  };
}

export interface AuditOptions {
  /**
   * The route's own code writes the entry when the action succeeds, with what
   * changed: only attempts that failed are logged here. Until 6 Nov 2026, 33
   * actions had two entries for each success, this one without an entity id.
   */
  failuresOnly?: boolean;
  /** The route parameter naming the record, where the default would pick another */
  idParam?: string;
  /**
   * Written with no one signed in as well (sign-in, registration, a password
   * reset asked for): the person, if any, is the one the response names
   * (`actorFromResponse`), else no one.
   */
  anonymous?: boolean;
  /** The person is the account the response returns (`data.user.id`), e.g. a registration */
  actorFromResponse?: boolean;
  /** Body keys kept out besides the credentials and free text (audit/redact.ts) */
  redact?: string[];
  /**
   * Collapse repeats of the same (action, outcome, actor, record) into one entry
   * for this many seconds. Only for routes the page fetches mechanically rather
   * than on a deliberate action: every WhatsApp media bubble and gallery tile
   * issues its own GET, so opening a conversation with 30 photos wrote 30
   * entries, again on every reload. Keeps "who first opened this attachment,
   * and when" — the part an investigation asks about — and drops the scroll
   * noise. (From the WhatsApp Cloud Module.)
   */
  dedupeTtlSec?: number;
  /**
   * Route-specific fields added to the details, read from the request on the
   * way in: the reference a DPDP data-access or erasure request arrived under,
   * so "under what request was this erased" has an answer in the trail.
   */
  extraDetails?: (req: Request) => Record<string, unknown> | undefined;
}

/**
 * WhatsApp subscriber identifiers, kept out of every entry on a WhatsApp record
 * (a `Wa*` entity) besides the credentials and free text (audit/redact.ts): in
 * the request body and in the before/after. A bulk import posts thousands of
 * real numbers, and erasing a contact scrubs its row and messages but never the
 * audit trail: an entry records THAT an import or an erasure happened, not who
 * was in it. (From the WhatsApp Cloud Module.)
 */
const WA_SUBSCRIBER_KEYS = ['phone', 'phones', 'waid', 'contacts'];
/** And on a contact: who the number belongs to, and what was collected about them */
const WA_CONTACT_KEYS = ['name', 'profilename', 'attributes', 'consentevidence', 'ctwaclid'];

function hiddenKeys(entity: string, redact: string[] = []): string[] {
  if (!/^Wa[A-Z]/.test(entity)) return redact;
  return [...redact, ...WA_SUBSCRIBER_KEYS, ...(entity === 'WaContact' ? WA_CONTACT_KEYS : [])];
}

/**
 * Claim the de-dupe slot for one (action, actor, record) window: true when the
 * entry was already written inside it. Fails OPEN — a duplicate entry is noise,
 * a missing one is a hole in the trail — and the disabled-mode Redis, whose
 * every command resolves null, would read as "already claimed" and turn the
 * trail off, so it counts as no store at all.
 */
async function alreadyRecorded(key: string, ttlSec: number): Promise<boolean> {
  if ((redis.status as string) === 'disabled') return false;
  try {
    return (await redis.set(`audit:dedupe:${key}`, '1', 'EX', ttlSec, 'NX')) !== 'OK';
  } catch (err) {
    logger.warn('Audit de-dupe store unavailable — writing the entry anyway', {
      err: err instanceof Error ? err.message : err,
    });
    return false;
  }
}

const idValue = (value: unknown): string | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
};

const asObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** The URL as kept: a secret in the path or the query is replaced. */
function safeUrl(url: string, params: Record<string, string>): string {
  let safe = url;
  for (const [name, value] of Object.entries(params)) {
    if (!SECRET_PARAMS.has(name.toLowerCase()) || !value) continue;
    safe = safe.split(encodeURIComponent(value)).join('[REDACTED]').split(value).join('[REDACTED]');
  }
  return safe.replace(SECRET_QUERY, '$1[REDACTED]');
}

/**
 * The records a bulk request names: an `ids` array or one ending in `Ids`, in
 * the body or one level down (the warehouse's `selection.ids`). Never
 * `excludeIds`, the records left out. null: the request names none.
 */
function bulkIds(body: unknown): string[] | null {
  const top = asObject(body);
  if (!top) return null;
  let named = false;
  const ids: string[] = [];
  const scan = (obj: Record<string, unknown>, depth: number) => {
    for (const [key, value] of Object.entries(obj)) {
      if (Array.isArray(value) && (key === 'ids' || (/Ids$/.test(key) && !/^exclude/i.test(key)))) {
        named = true;
        for (const item of value) {
          const id = idValue(item);
          if (id) ids.push(id);
        }
      } else if (depth === 0 && asObject(value)) {
        scan(asObject(value)!, 1);
      }
    }
  };
  scan(top, 0);
  return named ? ids : null;
}

/** The record a response returns: `data.id`, `data.<entity>.id`, `<entity>.id` or `id`. */
function responseId(sent: unknown, entity: string): string | undefined {
  const top = asObject(sent);
  if (!top) return undefined;
  const key = entity.charAt(0).toLowerCase() + entity.slice(1);
  const data = asObject(top.data);
  for (const holder of [data, asObject(data?.[key]), asObject(top[key]), top]) {
    const id = idValue(holder?.id);
    if (id) return id;
  }
  return undefined;
}

/** Why a request was refused, from the error it sent: `CODE: message`, cut short. */
function refusalReason(sent: unknown): string | undefined {
  const top = asObject(sent);
  if (!top) return undefined;
  const error = asObject(top.error);
  const code = typeof error?.code === 'string' ? error.code : undefined;
  const raw = error?.message ?? top.message;
  const message = typeof raw === 'string' ? raw : undefined;
  const reason = code && message ? `${code}: ${message}` : (code ?? message);
  return reason ? reason.slice(0, 300) : undefined;
}

/** The account a response returns: `data.user.id`, `user.id` or `data.userId`. */
function responseUserId(sent: unknown): string | undefined {
  const top = asObject(sent);
  const data = asObject(top?.data);
  return (
    idValue(asObject(data?.user)?.id) ?? idValue(asObject(top?.user)?.id) ?? idValue(data?.userId)
  );
}

/**
 * The record an action was on (6 Nov 2026: 41% of entries had none), in order:
 * what the handler set (`res.locals.auditEntityId`), the route's parameter
 * (`idParam`, `id`, else the one the entity is named after, else the first;
 * never a secret), the body's `id`, a bulk request's one record, the record a
 * successful response returns (a create's new id), and on `/me` routes the
 * account itself.
 */
function entityIdOf(args: {
  entity: string;
  opts: AuditOptions;
  locals: unknown;
  params: Record<string, string>;
  bodyId: unknown;
  ids: string[] | null;
  sent: unknown;
  succeeded: boolean;
  self: string | null;
}): string | undefined {
  const fromLocals = idValue(args.locals);
  if (fromLocals) return fromLocals;
  const params = args.params;
  const named = args.opts.idParam ? idValue(params[args.opts.idParam]) : undefined;
  if (named) return named;
  if (idValue(params.id)) return idValue(params.id);
  const candidates = Object.keys(params).filter((p) => !SECRET_PARAMS.has(p.toLowerCase()));
  const entity = args.entity.toLowerCase();
  const param =
    candidates.find((p) => entity.includes(p.replace(/Id$/, '').toLowerCase())) ?? candidates[0];
  if (param && idValue(params[param])) return idValue(params[param]);
  if (idValue(args.bodyId)) return idValue(args.bodyId);
  // Many records: their count is in the details, and no one id stands for them
  if (args.ids) return args.ids.length === 1 ? args.ids[0] : undefined;
  if (args.succeeded) {
    const created = responseId(args.sent, args.entity);
    if (created) return created;
  }
  return args.self ?? undefined;
}

/**
 * Middleware to automatically log audit events for sensitive routes.
 * Must be placed AFTER authentication middleware so `req.user` is available.
 *
 * Written once the response is sent (6 Nov 2026; it was written before the
 * handler ran): the entry can name the record a create made, and an attempt
 * that failed says so (outcome FAILED, with the status and the refusal's
 * code as the reason) instead of reading as done. `details.body` is the
 * request as it arrived, redacted (the engine's uptime chart reads
 * `body.action`).
 *
 * A handler can say more through `res.locals`: `auditEntityId` (the
 * record), `auditOutcome` and `auditReason` (e.g. a 200 that refused, or
 * INCOMPLETE for a sign-in waiting for its second factor), `auditActorId`
 * (who acted, when no one is signed in), `auditChanges` (what changed,
 * audit/diff.ts) and `auditDetails` (added to the details).
 *
 * Without `auditChanges`, a request that changes one record the route names
 * has its before and after read (audit/capture.ts, 7 Nov 2026): the record
 * just before the handler runs (the handler waits for that read, at most 1.5
 * s) and again once the response is sent.
 * @param action The action name (e.g., 'UPDATE_PROFILE')
 * @param entity The entity being affected (e.g., 'User')
 */
export const audit = (action: string, entity: string, opts: AuditOptions = {}) => {
  return (req: Request, res: Response, next: NextFunction) => {
    // This route writes its own entry: the staff-read log leaves it be (audit/reads.ts)
    if (res.locals) res.locals.auditedByRoute = true;
    if (!req.user && !opts.anonymous) return next();

    // As the request arrived: the handler may change the body, and by the
    // time the response is sent Express may have moved on from these params.
    const ip = req.ip || req.socket.remoteAddress;
    const userAgent = req.get('User-Agent');
    const params = { ...(req.params ?? {}) } as Record<string, string>;
    const url = safeUrl(req.originalUrl, params);
    // `req.body` can be undefined on POSTs sent with no body / no JSON
    // Content-Type (e.g. action routes like `/templates/sync`).
    const hidden = hiddenKeys(entity, opts.redact);
    const body =
      req.method !== 'GET' ? boundedBody(redactRequestBody(req.body, hidden)) : undefined;
    const bodyId = asObject(req.body)?.id;
    const ids = /bulk/i.test(action) || /bulk/i.test(req.path) ? bulkIds(req.body) : null;
    const signedIn = req.user;
    const extraIn = opts.extraDetails?.(req);

    // The record as it is before the handler changes it (audit/capture.ts):
    // one record a changing request names, not a bulk one, and not a create
    // (no id yet). failuresOnly routes' own code says what changed.
    const model =
      !opts.failuresOnly && !ids && CHANGING.has(req.method) ? capturable(entity) : null;
    const selfId = signedIn?.id && /\/me(?:[/?]|$)/.test(req.originalUrl) ? signedIn.id : null;
    const preId = model
      ? entityIdOf({
          entity,
          opts,
          locals: res.locals?.auditEntityId,
          params,
          bodyId,
          ids,
          sent: undefined,
          succeeded: false,
          self: selfId,
        })
      : undefined;
    const before: Promise<Snapshot | null> | null =
      model && preId ? snapshot(model, preId, preId === selfId) : null;

    // What the handler sends, for the record a create made
    let sent: unknown;
    const json = res.json.bind(res);
    res.json = ((payload?: unknown) => {
      sent = payload;
      return json(payload);
    }) as Response['json'];

    let written = false;
    const write = () => {
      if (written) return;
      written = true;
      // 'close' before 'finish': the client went away before the response
      const finished = res.writableFinished;
      const locals = (res.locals ?? {}) as Record<string, unknown>;
      const told = locals.auditOutcome;
      const failed = told === 'FAILED' || (told === undefined && res.statusCode >= 400);
      if (opts.failuresOnly && finished && !failed) return;
      // INCOMPLETE when the client left, or the handler says the action isn't
      // done yet (a sign-in waiting for its second factor)
      const outcome =
        !finished || told === 'INCOMPLETE' ? 'INCOMPLETE' : failed ? 'FAILED' : 'SUCCESS';
      const succeeded = outcome === 'SUCCESS';

      // Who: the user signed in (read now: some routes authenticate inside),
      // else whom the handler names (a sign-out by refresh token), else the
      // account a registration or sign-in returns
      const user = req.user ?? signedIn;
      const actor =
        user?.id ??
        idValue(locals.auditActorId) ??
        (opts.actorFromResponse && succeeded ? responseUserId(sent) : undefined);
      if (!actor && !opts.anonymous) return;
      const self = actor && /\/me(?:[/?]|$)/.test(req.originalUrl) ? actor : null;
      const reason =
        typeof locals.auditReason === 'string'
          ? locals.auditReason.slice(0, 300)
          : failed
            ? refusalReason(sent)
            : undefined;
      const extra = asObject(locals.auditDetails);
      const entityId = entityIdOf({
        entity,
        opts,
        locals: locals.auditEntityId,
        params,
        bodyId,
        ids,
        sent,
        succeeded,
        self,
      });
      const given = asObject(locals.auditChanges) as AuditChanges | null;
      // A WhatsApp handler that resolved an alias to the record (a contact named
      // by its phone number, on the DPDP routes) says so in `auditEntityId`: the
      // alias leaves the kept URL too, or the number the data subject asked us
      // to erase would sit in the trail for its whole retention. (Elsewhere the
      // URL stays as requested: a slug resolved to an id is no secret.)
      const rawId = params.id;
      const keptUrl =
        /^Wa[A-Z]/.test(entity) &&
        rawId &&
        entityId &&
        entityId !== rawId &&
        idValue(locals.auditEntityId) === entityId
          ? url.split(encodeURIComponent(rawId)).join(entityId).split(rawId).join(entityId)
          : url;

      // Fire and forget audit log (PII redacted)
      const send = async (
        captured: { changes: AuditChanges | null; omitted: number } | null,
        subjectId: string | null
      ) => {
        if (
          opts.dedupeTtlSec &&
          (await alreadyRecorded(
            `${action}:${outcome}:${actor ?? 'anonymous'}:${entityId ?? keptUrl}`,
            opts.dedupeTtlSec
          ))
        ) {
          return;
        }
        return AuditService.log({
          action,
          entity,
          entityId,
          performedBy: actor ?? null,
          outcome,
          reason,
          changes: given ?? captured?.changes ?? undefined,
          subjectId,
          details: {
            method: req.method,
            url: keptUrl,
            status: res.statusCode,
            // Kept here as well: what read the outcome before it had a column
            ...(outcome !== 'SUCCESS' ? { outcome } : {}),
            ...(ids ? { count: ids.length } : {}),
            ...(captured?.omitted ? { changesOmitted: captured.omitted } : {}),
            ...(extraIn ?? {}),
            ...(extra ?? {}),
            body,
          },
          ipAddress: Array.isArray(ip) ? ip[0] : ip,
          userAgent,
        });
      };

      // The record the entry names is the one read before: what changed is
      // read now (a refused attempt changed nothing; the handler may have said)
      if (!before || entityId !== preId) {
        void send(null, null);
        return;
      }
      void (async () => {
        const snap = await before;
        if (!snap) return send(null, null);
        const captured =
          succeeded && !given ? await changesSince(snap, hidden).catch(() => null) : null;
        return send(captured, snap.subjectId);
      })();
    };
    res.once('finish', write);
    res.once('close', write);

    // The handler runs once the record has been read (a read that fails is no snapshot)
    if (!before) return next();
    void (async () => {
      await before;
      next();
    })();
  };
};
