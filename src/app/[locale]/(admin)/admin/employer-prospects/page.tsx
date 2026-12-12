import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { updateEmployerProspect } from "@/features/admin/employer-prospect-actions";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type Prospect = {
 source_key:string; organization_name:string; record_kind:"direct_employer"|"recruitment_channel";
 location:string|null; role_title:string|null; role_details:string|null; phone:string|null; email:string|null;
 source_document:string; source_pages:number[]; source_excerpt:string;
 status:"new"|"contacted"|"qualified"|"converted"|"not_interested"|"closed";
 review_note:string|null; created_at:string;
};
type PageProps={params:Promise<{locale:string}>};

export default async function EmployerProspectsPage({params}:PageProps){
 const {locale:requestedLocale}=await params;
 const locale=routing.locales.find(item=>item===requestedLocale);
 if(!locale) notFound();
 setRequestLocale(locale);
 const mfa=await getPlatformAdminMfaStatus();
 const copy=await getTranslations("EmployerProspects");
 if(!mfa.aal2) return <main className="company-review-page page-container"><AdminConsoleNav/><AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId}/></main>;
 const supabase=await createSupabaseServerClient();
 const {data,error}=await supabase.rpc("admin_list_employer_prospects");
 if(error){console.error("Employer prospect queue could not be loaded.",{code:error.code});throw new Error("Employer prospect queue could not be loaded.");}
 const prospects=(data??[]) as Prospect[];
 const labels:Record<Prospect["status"],string>={
  new:copy("statuses.new"),contacted:copy("statuses.contacted"),qualified:copy("statuses.qualified"),
  converted:copy("statuses.converted"),not_interested:copy("statuses.notInterested"),closed:copy("statuses.closed")
 };
 return <main className="company-review-page page-container">
  <AdminConsoleNav/>
  <header className="company-review-heading">
   <p className="eyebrow"><span className="eyebrow-rule"/>{copy("eyebrow")}</p>
   <h1>{copy("title")}</h1><p>{copy("description")}</p>
  </header>
  <p role="status" aria-live="polite">{copy("privateNotice")}</p>
  <section className="company-review-list" aria-label={copy("listLabel")}>
   {prospects.map(prospect=><article className="company-review-card" key={prospect.source_key}>
    <header><span data-status={prospect.status}>{labels[prospect.status]}</span><time dateTime={prospect.created_at}>{new Intl.DateTimeFormat(locale,{dateStyle:"medium"}).format(new Date(prospect.created_at))}</time></header>
    <h2>{prospect.organization_name}</h2>
    <p>{prospect.record_kind==="recruitment_channel"?copy("recruitmentChannel"):copy("directEmployer")}</p>
    {prospect.role_title?<p><strong>{copy("role")}:</strong> {prospect.role_title}</p>:null}
    {prospect.location?<p><strong>{copy("location")}:</strong> {prospect.location}</p>:null}
    {prospect.role_details?<p>{prospect.role_details}</p>:null}
    {prospect.phone?<p><strong>{copy("phone")}:</strong> <a href={`tel:${prospect.phone.replace(/[^+0-9]/g,"")}`}>{prospect.phone}</a></p>:null}
    {prospect.email?<p><strong>{copy("email")}:</strong> <a href={`mailto:${prospect.email}`}>{prospect.email}</a></p>:null}
    <details><summary>{copy("sourceDetails")}</summary><p>{prospect.source_excerpt}</p><p>{copy("sourcePages")}: {prospect.source_pages.map(page => new Intl.NumberFormat(locale).format(page)).join(", ")}</p><p>{prospect.source_document}</p></details>
    <form action={updateEmployerProspect} className="company-review-form">
     <input type="hidden" name="sourceKey" value={prospect.source_key}/>
     <label>{copy("statusLabel")}<select name="status" defaultValue={prospect.status}>
      <option value="new">{labels.new}</option><option value="contacted">{labels.contacted}</option><option value="qualified">{labels.qualified}</option>
      <option value="converted">{labels.converted}</option><option value="not_interested">{labels.not_interested}</option><option value="closed">{labels.closed}</option>
     </select></label>
     <label>{copy("reviewNote")}<textarea name="reviewNote" maxLength={1000} rows={2} defaultValue={prospect.review_note??""}/></label>
     <button className="button button-dark" type="submit">{copy("save")}</button>
    </form>
   </article>)}
   {prospects.length===0?<p role="status">{copy("empty")}</p>:null}
  </section>
 </main>;
}
