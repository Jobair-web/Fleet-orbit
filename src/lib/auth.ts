import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { prisma } from "./prisma";

/**
 * BetterAuth — email + password and Google, Prisma adapter.
 * role / isActive / phone are additional fields on User. role and isActive
 * have `input: false`, so a self-registering user can never pick their own
 * role: registration (email or Google) always creates a CUSTOMER. Staff
 * accounts are created by an Admin through /api/users (which writes the
 * role server-side via Prisma directly, bypassing these hooks).
 *
 * Google is optional: the provider is only registered when both
 * GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set, so the app builds and
 * email/demo login keeps working before Google Cloud is configured.
 */
const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
export const googleAuthEnabled = Boolean(googleClientId && googleClientSecret);

export const auth = betterAuth({
  appName: "Fleet Orbit",
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    // Demo/course deployment: no email verification gate. Turn on with SMTP.
    requireEmailVerification: false,
  },
  ...(googleAuthEnabled
    ? {
        socialProviders: {
          google: {
            clientId: googleClientId as string,
            clientSecret: googleClientSecret as string,
          },
        },
      }
    : {}),
  account: {
    accountLinking: {
      enabled: true,
      // Deliberately NOT listing "google" as a trusted provider: in
      // BetterAuth, implicit linking to an existing account by email then
      // only happens when Google reports email_verified=true for that
      // address. A verified Google email matching an existing user links
      // to that same user and keeps their existing role; an unverified
      // one is refused instead of taking over the account.
      trustedProviders: [],
      allowDifferentEmails: false,
    },
  },
  user: {
    additionalFields: {
      role: { type: "string", required: false, defaultValue: "CUSTOMER", input: false },
      isActive: { type: "boolean", required: false, defaultValue: true, input: false },
      phone: { type: "string", required: false, input: true },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24,
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    // BetterAuth's built-in sign-in limit (3 / 10s) is too strict for a
    // demo where the examiner switches between the 5 role accounts.
    // Still rate-limited, just at a usable level per IP.
    customRules: {
      "/sign-in/email": { window: 60, max: 20 },
      "/sign-up/email": { window: 60, max: 10 },
      "/sign-in/social": { window: 60, max: 20 },
    },
  },
  databaseHooks: {
    user: {
      create: {
        // Every BetterAuth-driven sign-up (email or Google) is a Customer.
        // Force it server-side regardless of anything the client or the
        // OAuth profile contains. Admin/Fleet-Manager staff creation writes
        // via Prisma directly (src/lib/accounts.ts) and is not affected.
        before: async (user) => ({
          data: { ...user, role: "CUSTOMER", isActive: true },
        }),
      },
    },
    session: {
      create: {
        // Deactivated users cannot log in — email or Google: abort session
        // creation. This hook also fires on the OAuth callback path, and
        // getCurrentUser() re-checks isActive on every request as well.
        before: async (session) => {
          const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { isActive: true },
          });
          if (!user || !user.isActive) return false;
        },
      },
    },
  },
});

export type AuthSession = typeof auth.$Infer.Session;
