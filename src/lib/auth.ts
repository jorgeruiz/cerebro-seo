import { NextAuthOptions, getServerSession } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { PrismaAdapter } from "@next-auth/prisma-adapter";
import { prisma } from "@/lib/db";
import { UserRole } from "@prisma/client";

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),

  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: {
          scope: [
            "openid email profile",
            "https://www.googleapis.com/auth/webmasters.readonly",
            "https://www.googleapis.com/auth/analytics.readonly",
          ].join(" "),
          access_type: "offline",
          prompt: "consent",
        },
      },
    }),
  ],

  // JWT strategy: el middleware de next-auth llama a getToken() que solo decodifica JWTs.
  // Con database strategy la cookie tiene un UUID opaco → getToken() falla → redirect a /login.
  session: {
    strategy: "jwt",
  },

  // Google Workspace usa POST redirect en el consent screen.
  // SameSite=lax bloquea cookies en POST cross-site — cambiamos a "none" para state y pkce.
  cookies: {
    pkceCodeVerifier: {
      name: "__Secure-next-auth.pkce.code_verifier",
      options: { httpOnly: true, sameSite: "none", path: "/", secure: true },
    },
    state: {
      name: "__Secure-next-auth.state",
      options: { httpOnly: true, sameSite: "none", path: "/", secure: true, maxAge: 900 },
    },
  },

  pages: {
    signIn: "/login",
    error: "/login",
  },

  callbacks: {
    async signIn({ user, account }) {
      // On every Google login, update the stored tokens so they stay fresh.
      // NextAuth's PrismaAdapter only writes tokens on first link, not on re-login.
      if (account?.provider === "google" && user.id) {
        await prisma.account.updateMany({
          where: { userId: user.id, provider: "google" },
          data: {
            access_token: account.access_token,
            ...(account.refresh_token && { refresh_token: account.refresh_token }),
            ...(account.expires_at && { expires_at: account.expires_at }),
            ...(account.scope && { scope: account.scope }),
          },
        });
      }
      return true;
    },
    async jwt({ token, user }) {
      // user solo existe en el primer login — persistir id y role en el token
      if (user) {
        token.id = user.id;
        token.role = (user as unknown as { role: UserRole }).role;
      }
      // ADMIN_EMAILS: promueve a ADMIN sin tocar la BD.
      // Se re-evalúa en cada refresco de token — cambiar la env var surte efecto
      // en el siguiente login sin necesidad de UPDATE manual en la BD.
      const adminEmails = (process.env.ADMIN_EMAILS ?? "")
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      const email = (token.email as string | undefined)?.toLowerCase() ?? "";
      if (adminEmails.length > 0 && email && adminEmails.includes(email)) {
        token.role = UserRole.ADMIN;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as UserRole;

        // Re-evaluar ADMIN_EMAILS en cada sesión (no solo en jwt que solo corre en sign-in/refresh).
        // Esto permite cambiar ADMIN_EMAILS en Easypanel y que surta efecto sin que el usuario
        // cierre sesión — el rol se recalcula en cada request al servidor.
        const adminEmails = (process.env.ADMIN_EMAILS ?? "")
          .split(",")
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean);
        const email = session.user.email?.toLowerCase() ?? "";
        if (adminEmails.length > 0 && email && adminEmails.includes(email)) {
          session.user.role = UserRole.ADMIN;
        }
      }
      return session;
    },
  },
};

export const getSession = () => getServerSession(authOptions);

/**
 * Derives a human-readable slug from a user email.
 * "jorge@clicksociety.com.mx" → "jorge"
 * "felix.garcia@gmail.com" → "felix.garcia"
 */
export function emailToSlug(email: string | null | undefined): string {
  if (!email) return "unknown";
  return email.split("@")[0].toLowerCase();
}
