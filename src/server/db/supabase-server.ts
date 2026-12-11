import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import 'server-only'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "http://localhost:54321"
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "test-anon-key"

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Missing Supabase environment variables")
}

export const createSupabaseClient = () => {
  return createClient(supabaseUrl, supabaseAnonKey)
}

export const createSupabasePublicClient = () => {
  return createSupabaseClient()
}

export const createSupabaseServerClient = async (options?: {
  allowCookieWrites?: boolean
  experimental?: { appendPkceFlowIdToRedirects?: boolean }
}) => {
  const cookieStore = await cookies()
  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookieOptions: {
      path: "/",
      sameSite: "lax",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
    },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, options)
        }
      },
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      experimental: options?.experimental,
    },
  })
}

export const createSupabaseServiceClient = (options?: {
  allowCookieWrites?: boolean
  experimental?: { appendPkceFlowIdToRedirects?: boolean }
}) => {
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseServiceRoleKey) {
    throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY")
  }
  return createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      experimental: options?.experimental,
    },
  })
}
