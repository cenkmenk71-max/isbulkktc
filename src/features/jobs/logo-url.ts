const employerLogoUrlPatterns = [
  {
    hostname: "www.taskinhomes.com",
    pathname: /^\/images\/logo\.png$/,
  },
  {
    hostname: "www.akfinansbank.com.tr",
    pathname: /^\/img\/logo-dark\.png$/,
  },
  {
    hostname: "static.wixstatic.com",
    pathname: /^\/media\/a3c153_b79a53f203ca4892958a2fe6e0c9a822~mv2\.png\/v1\/fill\/w_58%2Ch_74%2Cal_c%2Cq_85%2Cusm_0\.66_1\.00_0\.01%2Cenc_avif%2Cquality_auto\/a3c153_b79a53f203ca4892958a2fe6e0c9a822~mv2\.png$/,
  },
  {
    hostname: "www.ozokgroup.com",
    pathname: /^\/images\/ozok-logo\.png$/,
  },
  {
    hostname: "api.isbulkibris.com",
    pathname:
      /^\/api\/employer\/logo\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  },
  {
    hostname: "innovia-iskibris.s3.eu-west-2.amazonaws.com",
    pathname: /^\/[0-9]+_[0-9a-f]+(?:-thumb@\d+)?\.(?:png|jpg|webp)$/i,
  },
] as const;

export function isSupportedEmployerLogoUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;

  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.search &&
      !url.hash &&
      employerLogoUrlPatterns.some(
        (pattern) =>
          url.hostname === pattern.hostname && pattern.pathname.test(url.pathname),
      )
    );
  } catch {
    return false;
  }
}
