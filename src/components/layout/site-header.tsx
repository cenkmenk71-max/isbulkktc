'use client'

import { useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowRight, BriefcaseBusiness, Building2, ChevronDown, Compass, Globe, LogOut, Mail, Menu, Package, UserRound, X, BookOpenText } from 'lucide-react'
import { Logo } from '@/components/brand/logo'
import NextLink from 'next/link'
import { Link, usePathname } from '@/i18n/navigation'
import { localeNames, routing } from '@/i18n/routing'
import { languageOptionHref } from '@/components/layout/language-links'
import { activateAccountWorkspace, signOut } from '@/features/identity/actions'
import { PendingActionSubmitButton } from '@/components/forms/pending-action-submit-button'
import { getHeaderSession } from '@/features/identity/header-session-actions'
import type { HeaderSessionState } from '@/features/identity/header-session'

export function SiteHeader() {
  const [open, setOpen] = useState(false)
  const [session, setSession] = useState<HeaderSessionState>({ signedIn: false })
  const menuButtonRef = useRef<HTMLButtonElement | null>(null)
  const navRef = useRef<HTMLDivElement | null>(null)
  const locale = useLocale()
  const pathname = usePathname()
  const navCopy = useTranslations('Nav')
  const languageCopy = useTranslations('LanguageMenu')
  const workspaceCopy = useTranslations('AccountWorkspace')

  function closeMenu() { setOpen(false) }

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        menuButtonRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  // Mobil menü açıkken menü butonu ve menü kapsayıcısı dışına dokunulduğunda
  // (pointerdown / mousedown) menüyü kapat. Menü butonuna yapılan tıklama
  // çakışmasın: buton hedefi erken dönülüp bileşenin kendi onClick'i toggle
  // işini görür.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (menuButtonRef.current?.contains(target)) return
      if (navRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  // The layout is shared with statically prerendered public routes, so the
  // session is fetched here (after hydration) instead of read during render.
  // Re-runs on navigation so the variant follows a sign-in/sign-out.
  useEffect(() => {
    let active = true
    getHeaderSession()
      .then((next) => { if (active) setSession(next) })
      .catch(() => { if (active) setSession({ signedIn: false }) })
    return () => { active = false }
  }, [pathname])

  function isCurrentNavigationItem(href: string) {
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  const navigation = [
    { href: '/jobs' as const, label: navCopy('jobs'), icon: BriefcaseBusiness },
    { href: '/freelance' as const, label: navCopy('freelance'), icon: BriefcaseBusiness },
    { href: '/companies' as const, label: navCopy('employer'), icon: Building2 },
    { href: '/packages' as const, label: navCopy('packages'), icon: Package },
    { href: '/about' as const, label: navCopy('about'), icon: Compass },
    { href: '/blog' as const, label: navCopy('blog'), icon: BookOpenText },
    { href: '/contact' as const, label: navCopy('contact'), icon: Mail },
  ]

  return (
    <>
      <a className="skip-link" href="#main">{navCopy('skipToContent')}</a>
      <header className="site-header">
        <div className="page-container header-inner">
          <Link href="/#top" aria-label={navCopy('homeLabel')} className="header-brand" onClick={closeMenu}>
            <Logo tone="dark" />
          </Link>
          <nav className="desktop-nav" aria-label={navCopy('primaryNavigation')}>
            {navigation.map(({ href, label, icon: Icon }) => {
              const active = isCurrentNavigationItem(href)
              return <Link
                href={href}
                key={label}
                onClick={closeMenu}
                className={active ? 'is-active' : undefined}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={16} aria-hidden="true" />{label}
              </Link>
            })}
            {session.signedIn && session.isPlatformAdmin && (
              <>
                <Link href="/admin/company-profiles">{navCopy('adminPanel')}</Link>
                <Link href="/admin/accounts">{workspaceCopy('adminAccounts')}</Link>
              </>
            )}
          </nav>
          <div className="header-actions">
            <details className="language-picker">
              {/* The locale code is the visible label, so the accessible name
                  must contain it; a bare "Interface language" fails WCAG 2.5.3. */}
              <summary className="language-switch" aria-label={`${languageCopy('title')}: ${locale.toUpperCase()}`}>
                <Globe size={15} aria-hidden="true" /><span>{locale.toUpperCase()}</span><ChevronDown size={12} aria-hidden="true" />
              </summary>
              <div className="language-menu" aria-label={languageCopy('title')}>
                <div className="language-menu-heading"><strong>{languageCopy('title')}</strong></div>
                {routing.locales.map((code) => (
                  <NextLink key={code} href={languageOptionHref(pathname, code)} hrefLang={code} lang={code} className={`language-option ${locale === code ? 'is-current' : ''}`} aria-current={locale === code ? 'page' : undefined}><span className="language-code">{code.toUpperCase()}</span><span className="language-name">{localeNames[code]}</span>{locale === code && <span className="language-current-mark" aria-label={navCopy('currentLanguage')}>✓</span>}</NextLink>
                ))}
                <p className="language-menu-note">{languageCopy('notice')}</p>
              </div>
            </details>
            {session.signedIn ? (
              <>
                <details className="language-picker account-workspace-picker">
                  <summary className="language-switch" aria-label={workspaceCopy('menuLabel')}>
                    <BriefcaseBusiness size={15} aria-hidden="true" />
                    <span>{workspaceCopy('menuLabel')}</span>
                    <ChevronDown size={12} aria-hidden="true" />
                  </summary>
                  <div className="language-menu" aria-label={workspaceCopy('menuLabel')}>
                    <div className="language-menu-heading"><strong>{workspaceCopy('menuLabel')}</strong></div>
                    {session.candidateWorkspace ? (
                      <Link href="/profile/dashboard" className="language-option">
                        <span className="language-name">{workspaceCopy('candidate')}</span>
                        <span className="language-current-mark">✓</span>
                      </Link>
                    ) : session.candidateWorkspaceSuspended ? (
                      <p className="language-menu-note">{workspaceCopy('candidateSuspended')}</p>
                    ) : (
                      <form action={activateAccountWorkspace}>
                        <input type="hidden" name="accountType" value="candidate" />
                        <button className="language-option account-workspace-action" type="submit">
                          <span className="language-name">{workspaceCopy('activateCandidate')}</span>
                        </button>
                      </form>
                    )}
                    {session.employerWorkspace ? (
                      <Link href="/company/dashboard" className="language-option">
                        <span className="language-name">{workspaceCopy('employer')}</span>
                        <span className="language-current-mark">✓</span>
                      </Link>
                    ) : session.employerWorkspaceSuspended ? (
                      <p className="language-menu-note">{workspaceCopy('employerSuspended')}</p>
                    ) : (
                      <form action={activateAccountWorkspace}>
                        <input type="hidden" name="accountType" value="employer" />
                        <button className="language-option account-workspace-action" type="submit">
                          <span className="language-name">{workspaceCopy('activateEmployer')}</span>
                        </button>
                      </form>
                    )}
                  </div>
                </details>
                <Link href={session.dashboardHref} className="header-login">{navCopy('account')}</Link>
                <form action={signOut} className="header-signout">
                  <PendingActionSubmitButton className="button button-dark header-post">
                    <LogOut size={16} aria-hidden="true"/><span>{navCopy('signOut')}</span>
                  </PendingActionSubmitButton>
                </form>
              </>
            ) : (
              <>
                <Link href="/login" className="header-login">{navCopy('login')}</Link>
                <Link href="/register" className="button button-dark header-post">
                  <UserRound size={16} aria-hidden="true"/><span>{navCopy('register')}</span>
                </Link>
              </>
            )}
            <button
              ref={menuButtonRef}
              className="mobile-menu-button"
              type="button"
              onClick={() => setOpen((current) => !current)}
              aria-label={open ? navCopy('closeMenu') : navCopy('openMenu')}
              aria-expanded={open}
              aria-controls="mobile-primary-navigation"
            >
              {open ? <X size={19} /> : <Menu size={19} />}
            </button>
          </div>
        </div>
        <nav
          ref={navRef}
          id="mobile-primary-navigation"
          className="mobile-nav page-container"
          aria-label={navCopy('primaryNavigation')}
          hidden={!open}
        >
            {navigation.map(({ href, label, icon: Icon }) => {
              const active = isCurrentNavigationItem(href)
              return <Link
                href={href}
                key={label}
                onClick={closeMenu}
                className={active ? 'is-active' : undefined}
                aria-current={active ? 'page' : undefined}
              ><span><Icon size={17} aria-hidden="true"/>{label}</span><ArrowRight size={15} aria-hidden="true"/></Link>
            })}
            {session.signedIn ? (
              <>
                <Link href={session.dashboardHref} onClick={closeMenu}>{navCopy('account')}<ArrowRight size={15} aria-hidden="true"/></Link>
                <div className="mobile-nav-workspaces" aria-label={workspaceCopy('menuLabel')}>
                  <strong>{workspaceCopy('menuLabel')}</strong>
                  {session.candidateWorkspace ? (
                    <Link href="/profile/dashboard" onClick={closeMenu}>{workspaceCopy('candidate')}<ArrowRight size={15} aria-hidden="true"/></Link>
                  ) : session.candidateWorkspaceSuspended ? (
                    <p className="language-menu-note">{workspaceCopy('candidateSuspended')}</p>
                  ) : (
                    <form action={activateAccountWorkspace}>
                      <input type="hidden" name="accountType" value="candidate" />
                      <button type="submit">{workspaceCopy('activateCandidate')}<ArrowRight size={15} aria-hidden="true"/></button>
                    </form>
                  )}
                  {session.employerWorkspace ? (
                    <Link href="/company/dashboard" onClick={closeMenu}>{workspaceCopy('employer')}<ArrowRight size={15} aria-hidden="true"/></Link>
                  ) : session.employerWorkspaceSuspended ? (
                    <p className="language-menu-note">{workspaceCopy('employerSuspended')}</p>
                  ) : (
                    <form action={activateAccountWorkspace}>
                      <input type="hidden" name="accountType" value="employer" />
                      <button type="submit">{workspaceCopy('activateEmployer')}<ArrowRight size={15} aria-hidden="true"/></button>
                    </form>
                  )}
                </div>
                {session.signedIn && session.isPlatformAdmin && (
                  <>
                    <Link href="/admin/company-profiles" onClick={closeMenu}>{navCopy('adminPanel')}<ArrowRight size={15} aria-hidden="true"/></Link>
                    <Link href="/admin/accounts" onClick={closeMenu}>{workspaceCopy('adminAccounts')}<ArrowRight size={15} aria-hidden="true"/></Link>
                  </>
                )}
                <form action={signOut} className="mobile-nav-primary-form">
                  <PendingActionSubmitButton className="mobile-nav-primary"><LogOut size={17} aria-hidden="true"/>{navCopy('signOut')}</PendingActionSubmitButton>
                </form>
              </>
            ) : (
              <>
                <Link href="/login" onClick={closeMenu}>{navCopy('login')}<ArrowRight size={15} aria-hidden="true"/></Link>
                <Link href="/register" className="mobile-nav-primary" onClick={closeMenu}>{navCopy('register')}<ArrowRight size={15} aria-hidden="true"/></Link>
              </>
            )}
        </nav>
      </header>
    </>
  )
}
