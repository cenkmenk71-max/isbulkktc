import { defineRouting } from 'next-intl/routing'

export const routing = defineRouting({
  locales: ['tr', 'en', 'ru', 'el', 'fa', 'de', 'he'],
  defaultLocale: 'tr',
  localePrefix: 'as-needed',
  localeDetection: false,
  // The middleware writes NEXT_LOCALE on every document navigation. next-intl's
  // default is `{name: 'NEXT_LOCALE', sameSite: 'lax'}` with no `Secure`, and
  // `receiveRoutingConfig` merges this option over that default, so passing
  // `secure` alone keeps `name`/`sameSite`. `HttpOnly` is deliberately absent:
  // the language switcher writes this cookie from `document.cookie`, which
  // cannot set it. Every other cookie the app writes is Secure in production.
  localeCookie: { secure: process.env.NODE_ENV === 'production' },
  // next-intl's middleware otherwise sets a `Link` response header advertising
  // every locale variant of the request path. That is wrong here on two counts:
  // job-detail pages serve one Turkish text under all six prefixes and
  // canonicalise to the default locale, so the header would advertise five
  // non-canonical URLs as alternates; and the header is emitted for any path,
  // including 404s. The genuine, localized routes already declare their
  // alternates in the HTML `<head>` via `createLocalizedPageMetadata`, so the
  // header is redundant there and misleading everywhere else.
  alternateLinks: false,
})

export type AppLocale = (typeof routing.locales)[number]

export function isAppLocale(locale: string): locale is AppLocale {
  return routing.locales.some((supportedLocale) => supportedLocale === locale)
}

export const localeNames: Record<AppLocale, string> = {
  tr: 'Türkçe',
  en: 'English',
  ru: 'Русский',
  el: 'Ελληνικά',
  fa: 'فارسی',
  de: 'Deutsch',
  he: 'עברית',
}

export function isRightToLeftLocale(locale: AppLocale): boolean {
  return locale === 'fa' || locale === 'he'
}

export function getLocalePrefix(locale: AppLocale): string {
  return locale === routing.defaultLocale ? '' : `/${locale}`
}
