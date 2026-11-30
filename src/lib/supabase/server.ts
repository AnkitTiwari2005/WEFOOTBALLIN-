import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getEnv, isSupabaseConfigured } from "@/lib/env";

/**
 * Per-request Supabase SSR client respecting user session cookies & RLS.
 * Compatible with Next.js 14 synchronous cookies().
 */
export function getSupabaseServer() {
  if (!isSupabaseConfigured()) return null;
  const env = getEnv();
  const cookieStore = cookies();

  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from read-only Server Component render — safe to ignore
        }
      },
    },
  });
}
