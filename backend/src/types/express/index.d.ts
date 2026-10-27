import type { Role } from '@prisma/client';
import type { EffectivePermissions } from '../../services/permission.service';
import type { EmployerContext } from '../../services/employer-context.service';

declare global {
  namespace Express {
    interface User {
      id: string;
      email: string;
      role: Role;
      firstName?: string | null;
      lastName?: string | null;
      isEmailVerified?: boolean;
      mfaEnabled?: boolean;
      sessionId?: string;
    }

    interface Request {
      user?: User;
      /**
       * Registry key enforced by `requirePermission` on this route, stamped
       * so the activity middleware can attribute the call to a domain
       * without re-deriving it from the URL.
       */
      permissionKey?: string;
      /**
       * The admin's resolved grant list, memoised for the duration of the
       * request by `requirePermission`. Lets a handler run a second,
       * finer-grained check (e.g. per-field) without another Redis/DB hit.
       */
      adminPermissions?: EffectivePermissions;
      /**
       * The employer's company workspace (owner or team seat), memoised for
       * the request by `loadEmployerContext` (middleware/team-permission.ts).
       * `null`: an employer in no company; `undefined`: not looked up yet.
       */
      employerContext?: EmployerContext | null;
      /**
       * The billing account this request works on (middleware/billing-account.ts):
       * the company's (its owner's) for a team member, else the caller's own.
       */
      billingUserId?: string;
    }
  }
}
