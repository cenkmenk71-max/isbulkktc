"use server";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import {requirePlatformRole} from "@/server/dal/user";
import {createSupabaseServerClient} from "@/server/db/supabase-server";
import {getLocalePrefix} from "@/i18n/routing";
const InputSchema=z.object({
 sourceKey:z.string().min(1).max(100).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
 status:z.enum(["new","contacted","qualified","converted","not_interested","closed"]),
 reviewNote:z.string().max(1000)
});
export async function updateEmployerProspect(formData:FormData):Promise<void>{
 const user=await requirePlatformRole("platform_admin");
 const parsed=InputSchema.safeParse({sourceKey:formData.get("sourceKey"),status:formData.get("status"),reviewNote:formData.get("reviewNote")??""});
 if(!parsed.success) throw new Error("Invalid employer prospect update.");
 const supabase=await createSupabaseServerClient();
 const {error}=await supabase.rpc("admin_update_employer_prospect",{
  _source_key:parsed.data.sourceKey,_status:parsed.data.status,_review_note:parsed.data.reviewNote||null
 });
 if(error){
  if(error.code==="42501") throw new Error("Administrator permission or MFA is required.");
  if(error.code==="22023") throw new Error("The prospect record or submitted values are invalid.");
  console.error("Employer prospect update failed.",{code:error.code});
  throw new Error("Employer prospect update failed.");
 }
 revalidatePath(`${getLocalePrefix(user.locale)}/admin/employer-prospects`);
}
