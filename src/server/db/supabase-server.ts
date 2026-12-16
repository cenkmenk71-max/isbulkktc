import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { cache } from 'react'
import { cookies } from 'next/headers'
import 'server-only'

import { getSupabaseAnonKey, getSupabaseUrl } from './supabase-env'

export const createSupabaseClient = () => {
  return createClient(getSupabaseUrl(), getSupabaseAnonKey())
}

export const createSupabasePublicClient = () => {
  return createSupabaseClient()
}

// React.cache is scoped to the current server request/render. Reusing the
// cookie-bound client ensures a verified getUser() call also covers later
// PostgREST requests, without ever sharing one visitor's cookies with another.
const getRequestSupabaseServerClient = cache(
  async (appendPkceFlowIdToRedirects: boolean) => {
    const supabaseUrl = getSupabaseUrl()
    const anonKey = getSupabaseAnonKey()
    const cookieStore = await cookies()
    return createServerClient(supabaseUrl, anonKey, {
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
        experimental: appendPkceFlowIdToRedirects
          ? { appendPkceFlowIdToRedirects: true }
          : undefined,
      },
    })
  },
)

export const createSupabaseServerClient = async (options?: {
  allowCookieWrites?: boolean
  experimental?: { appendPkceFlowIdToRedirects?: boolean }
}) =>
  getRequestSupabaseServerClient(
    Boolean(options?.experimental?.appendPkceFlowIdToRedirects),
  )

export const createSupabaseServiceClient = (options?: {
  allowCookieWrites?: boolean
  experimental?: { appendPkceFlowIdToRedirects?: boolean }
}) => {
  const supabaseUrl = getSupabaseUrl()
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
