import { createSupabaseServerClient } from "@/server/db/supabase-server"

export async function getCurrentUser() {
  const supabase = await createSupabaseServerClient()
  if (!supabase) {
    return null
  }
  const { data: { user }, error } = await supabase.auth.getUser()
  
  if (error || !user) {
    return null
  }
  
  return user
}

export async function getCurrentUserId() {
  const user = await getCurrentUser()
  return user?.id ?? null
}