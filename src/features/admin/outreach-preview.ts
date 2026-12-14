const PREVIEW_UNSUBSCRIBE_PATH = "/api/email/unsubscribe";
const PREVIEW_ONLY_TOKEN = /(?:[?&](?:token|code|s)=)(?:SAMPLE|PREVIEW-ONLY)(?:[&#]|$)/i;

export function prepareAdminOutreachPreviewHtml(html: string): string {
  return html.replace(/<a\b[^>]*>/gi, (openingTag) => {
    const href = /\bhref=(["'])(.*?)\1/i.exec(openingTag);
    const target = href?.[2] ?? "";

    if (href && target.includes(PREVIEW_UNSUBSCRIBE_PATH)) {
      return openingTag
        .replace(href[0], 'href="#preview-only-unsubscribe"')
        .replace(/>$/, ' aria-disabled="true" data-preview-only="unsubscribe">');
    }

    if (href && PREVIEW_ONLY_TOKEN.test(target)) {
      return openingTag
        .replace(href[0], 'href="#preview-only-token"')
        .replace(/>$/, ' aria-disabled="true" data-preview-only="token">');
    }

    if (/\btarget\s*=/.test(openingTag)) return openingTag;
    const rel = /\brel\s*=/.test(openingTag) ? "" : ' rel="noopener noreferrer"';
    return openingTag.replace(/>$/, ' target="_blank"' + rel + ">");
  });
}
