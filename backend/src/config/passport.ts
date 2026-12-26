import passport from 'passport';
import type { StrategyOptions } from 'passport-jwt';
import { Strategy as JwtStrategy, ExtractJwt } from 'passport-jwt';
import { Strategy as LocalStrategy } from 'passport-local';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { Strategy as LinkedInStrategy } from 'passport-linkedin-oauth2';
import { verifyPassword } from '../utils/password';
import prisma from './prisma';
import logger from './logger';
import { env } from './env';
import { oauthStateStore, requestedRoleOf } from './oauth-state';
import { providerName } from '../utils/person-name';
import { Role, type User } from '@prisma/client';

// JWT Strategy
const jwtOptions: StrategyOptions = {
  jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
  secretOrKey: env.JWT_SECRET,
};

passport.use(
  new JwtStrategy(jwtOptions, async (payload, done) => {
    try {
      const user = await prisma.user.findUnique({
        where: { id: payload.userId },
        select: { id: true, email: true, role: true, isEmailVerified: true },
      });

      if (!user) {
        return done(null, false);
      }

      return done(null, user);
    } catch (error) {
      return done(error, false);
    }
  })
);

// Local Strategy (email/password login)
passport.use(
  new LocalStrategy(
    { usernameField: 'email', passwordField: 'password' },
    async (email, password, done) => {
      try {
        const user = await prisma.user.findUnique({
          where: { email: email.toLowerCase() },
        });

        if (!user || !user.password) {
          return done(null, false, { message: 'Invalid email or password' });
        }

        const isMatch = await verifyPassword(password, user.password);

        if (!isMatch) {
          return done(null, false, { message: 'Invalid email or password' });
        }

        return done(null, user);
      } catch (error) {
        return done(error);
      }
    }
  )
);

/** Why a provider's sign-in was refused; app/auth/callback/page.tsx has the wording. */
type SignInRefusal = 'email_not_verified' | 'account_unavailable';

/**
 * The account a provider's sign-in opens, or why it can't.
 *
 * Finding the account by email only means something if the provider says it verified
 * the address, so a sign-in without that is refused.
 *
 * An account that never confirmed the address becomes its owner's, without the
 * password it was made with (services/unconfirmed-account.ts).
 *
 * An account with MFA is left as it is: socialCallback asks for its code first.
 */
async function accountForProvider(args: {
  idField: 'googleId' | 'linkedinId';
  providerId: string;
  email: string;
  emailVerified: boolean;
  role: Role;
  firstName: string;
  lastName: string;
  avatar?: string;
}): Promise<{ user: User } | { refused: SignInRefusal }> {
  if (!args.emailVerified) return { refused: 'email_not_verified' };
  const email = args.email.toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) {
    const user = await prisma.user.create({
      data: {
        email,
        firstName: providerName(args.firstName),
        lastName: providerName(args.lastName),
        [args.idField]: args.providerId,
        avatar: args.avatar,
        role: args.role,
        isEmailVerified: true,
      },
    });
    // A new employer whose provider verified the email: the enterprise quotes
    // they sent as a guest with it become theirs (23 Nov 2026)
    if (user.role === Role.EMPLOYER) {
      void import('../services/quote.service')
        .then(({ linkGuestQuotesToUser }) => linkGuestQuotesToUser(user.id, email))
        .catch(() => {});
    }
    return { user };
  }

  if (!existing.isActive || existing.isSuspended) return { refused: 'account_unavailable' };
  if (existing.mfaEnabled) return { user: existing };

  const google = args.idField === 'googleId';
  const link = {
    ...(google ? { googleId: args.providerId } : { linkedinId: args.providerId }),
    avatar: args.avatar,
  };
  // Signed up for with a password, by whoever had this address to type, and
  // never confirmed. This sign-in proves whose address it is, so that password
  // must not open the account any more
  if (!existing.isEmailVerified) {
    const { takeOverUnconfirmed } = await import('../services/unconfirmed-account');
    const provider = google ? 'Google' : 'LinkedIn';
    return { user: await takeOverUnconfirmed(existing, { provider, link }) };
  }
  return { user: await prisma.user.update({ where: { id: existing.id }, data: link }) };
}

/** The role a first-time sign-up asked for; anything unexpected is a job seeker. */
const roleFrom = (req: any): Role =>
  requestedRoleOf(req) === 'EMPLOYER' ? Role.EMPLOYER : Role.CANDIDATE;

// Google Strategy
if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        callbackURL: env.GOOGLE_CALLBACK_URL,
        store: oauthStateStore,
        passReqToCallback: true,
      },
      async (req: any, _accessToken: string, _refreshToken: string, profile: any, done: any) => {
        try {
          const email = profile.emails?.[0].value;

          if (!email) {
            return done(new Error('No email found in Google profile'), false);
          }

          // Links the Google account if the user exists, creates the user if not
          const result = await accountForProvider({
            idField: 'googleId',
            providerId: profile.id,
            email,
            emailVerified: String(profile.emails?.[0].verified) === 'true',
            role: roleFrom(req),
            firstName: profile.name?.givenName || '',
            lastName: profile.name?.familyName || '',
            avatar: profile.photos?.[0]?.value,
          });

          return 'refused' in result
            ? done(null, false, { reason: result.refused })
            : done(null, result.user);
        } catch (error) {
          logger.error('Google Auth Error:', error);
          return done(error as Error, false);
        }
      }
    )
  );
}

/**
 * LinkedIn's sign-in through OpenID Connect. passport-linkedin-oauth2 is still on the
 * retired profile API in its newest version, so it only provides the OAuth steps; the
 * profile comes from userinfo, which says whether LinkedIn verified the address. The
 * LinkedIn app needs the "Sign In with LinkedIn using OpenID Connect" product.
 */
class LinkedInOidcStrategy extends LinkedInStrategy {
  userProfile(accessToken: string, done: (err?: unknown, profile?: unknown) => void): void {
    const oauth2 = (this as any)._oauth2;
    oauth2.useAuthorizationHeaderforGET(true);
    oauth2.get('https://api.linkedin.com/v2/userinfo', accessToken, (err: any, body: any) => {
      if (err) {
        done(new Error(`LinkedIn userinfo failed (${err.statusCode ?? err.message})`));
        return;
      }
      try {
        const info = JSON.parse(String(body));
        done(null, {
          provider: 'linkedin',
          id: info.sub,
          displayName: info.name,
          name: { givenName: info.given_name, familyName: info.family_name },
          emails: info.email ? [{ value: info.email, verified: info.email_verified }] : [],
          photos: info.picture ? [{ value: info.picture }] : [],
        });
      } catch (parseError) {
        done(parseError);
      }
    });
  }
}

// LinkedIn Strategy
if (env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET) {
  passport.use(
    new LinkedInOidcStrategy(
      {
        clientID: env.LINKEDIN_CLIENT_ID,
        clientSecret: env.LINKEDIN_CLIENT_SECRET,
        callbackURL: env.LINKEDIN_CALLBACK_URL,
        scope: ['openid', 'profile', 'email'],
        store: oauthStateStore,
        passReqToCallback: true,
      } as any,
      async (req: any, _accessToken: string, _refreshToken: string, profile: any, done: any) => {
        try {
          const email = profile.emails?.[0].value;

          if (!email) {
            return done(new Error('No email found in LinkedIn profile'), false);
          }

          const result = await accountForProvider({
            idField: 'linkedinId',
            providerId: profile.id,
            email,
            emailVerified: String(profile.emails?.[0].verified) === 'true',
            role: roleFrom(req),
            firstName: profile.name?.givenName || '',
            lastName: profile.name?.familyName || '',
            avatar: profile.photos?.[0]?.value,
          });

          return 'refused' in result
            ? done(null, false, { reason: result.refused })
            : done(null, result.user);
        } catch (error) {
          logger.error('LinkedIn Auth Error:', error);
          return done(error, false);
        }
      }
    )
  );
}

export default passport;
