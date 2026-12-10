import { createClient } from '@supabase/supabase-js'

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

export const createSupabaseServerClient = (options?: {
  allowCookieWrites?: boolean
  experimental?: { appendPkceFlowIdToRedirects?: boolean }
}) => {
  return createSupabaseServiceClient(options)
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
