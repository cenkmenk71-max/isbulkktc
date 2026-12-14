const PREVIEW_UNSUBSCRIBE_URL =
  "https://isbulkktc.com/api/email/unsubscribe?preview=admin-console";

export function prepareAdminOutreachPreviewHtml(html: string): string {
  return html.replace(/<a\b[^>]*>/gi, (openingTag) => {
    const href = /\bhref=(["'])(.*?)\1/i.exec(openingTag);
    if (href?.[2] === PREVIEW_UNSUBSCRIBE_URL) {
      return openingTag
        .replace(href[0], 'href="#preview-only-unsubscribe"')
        .replace(/>$/, ' aria-disabled="true" data-preview-only="unsubscribe">');
    }

    if (/\btarget\s*=/.test(openingTag)) return openingTag;
    const rel = /\brel\s*=/.test(openingTag) ? "" : ' rel="noopener noreferrer"';
    return openingTag.replace(/>$/, ' target="_blank"' + rel + ">");
  });
}
