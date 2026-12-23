import { useEffect, useRef, useState } from 'react';
import { Globe, Menu, ShieldAlert, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { isActivePath, type RoutePath } from '../../utils/router';
import { handleHomeLogoClick } from '../../utils/scroll';
import { getDashboardRouteForRoles } from '../../utils/authValidation';
import { AppLink } from '../ui/Button';
import { SwasthyaSetuLogo } from '../brand/SwasthyaSetuLogo';
import { AccountMenu } from './AccountMenu';
import { NotificationBell } from '../notifications/NotificationBell';
import { SosModal } from './SosModal';

export function Header() {
  const { currentPath, language, setLanguage, t, p2, p6, p7, p8 } = useApp();
  const { configured, loading, user, roles, rolesResolved, signOut } = useAuth();
  const [langOpen, setLangOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sosOpen, setSosOpen] = useState(false);

  const langRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLangOpen(false);
    setMobileOpen(false);
  }, [currentPath]);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (langRef.current && !langRef.current.contains(target)) {
        setLangOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLangOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const primaryLinks: Array<{ to: RoutePath; label: string }> = [
    { to: '/', label: t.nav.home },
    { to: '/hospitals', label: t.nav.hospitals },
    { to: '/doctors', label: t.nav.doctors },
    { to: '/services', label: t.nav.services },
    {
      to: '/appointments',
      label: language === 'ne' ? 'अपोइन्टमेन्ट' : 'Appointments',
    },
  ];

  const mobileSecondaryLinks: Array<{ to: RoutePath; label: string }> = [
    { to: '/ai-assistant', label: p8.aiAssistant.tabTitle },
    { to: '/messages', label: p7.navLabel },
    { to: '/maternal-care', label: p6.navLabel },
    { to: '/medicines', label: language === 'ne' ? 'औषधि र तालिका' : 'Medicines' },
    { to: '/records', label: language === 'ne' ? 'मेडिकल रेकर्ड' : 'Health Records' },
    { to: '/easy-mode', label: p2.accountMenu.easyMode },
    { to: '/settings', label: p2.accountMenu.settings },
    { to: '/help', label: t.nav.help },
  ];

  const isAdmin = !loading && rolesResolved && roles.includes('admin');
  const isDoctor = !loading && rolesResolved && !isAdmin && roles.includes('doctor');
  const dashboardRoute = loading || !rolesResolved ? '/dashboard' : getDashboardRouteForRoles(roles);
  const dashboardLabel = isAdmin
    ? p2.accountMenu.adminDashboard
    : isDoctor
      ? p2.accountMenu.doctorDashboard
      : p2.accountMenu.dashboard;

  const sosLabel = language === 'ne' ? 'आपत्कालीन SOS' : 'Emergency SOS';

  return (
    <>
      <header className="sticky top-0 z-40 border-t-2 border-t-brand border-b border-border bg-surface/95 shadow-[var(--cc-shadow-sm)] backdrop-blur-md safe-top">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-5 lg:max-w-none lg:gap-4 lg:pl-11 lg:pr-6 xl:gap-6 xl:pl-12 xl:pr-8">
          {/* Zone 1: Brand wordmark + synchronized ECG monitor */}
          <AppLink
            to="/"
            onClick={(event) => {
              handleHomeLogoClick({
                event,
                currentPath,
                onBeforeNavigate: () => {
                  setLangOpen(false);
                  setMobileOpen(false);
                },
              });
            }}
            className="flex min-w-0 shrink-0 items-center whitespace-nowrap hover:opacity-90"
          >
            <SwasthyaSetuLogo variant="horizontal" language={language} showEcg />
          </AppLink>

          {/* Zone 2: Desktop Primary Navigation with Dedicated Services Tab */}
          <nav
            aria-label={t.nav.primaryNavigation}
            className="hidden items-center gap-0.5 lg:flex xl:gap-1.5"
          >
            {primaryLinks.map((item) => {
              const active = isActivePath(currentPath, item.to);
              return (
                <AppLink
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-10 items-center rounded-xl px-2.5 py-2 text-[13px] whitespace-nowrap shrink-0 cc-transition xl:px-3.5 xl:text-sm ${
                    active
                      ? 'bg-brand font-semibold text-white shadow-[var(--cc-shadow-sm)]'
                      : 'font-medium text-ink-secondary hover:bg-surface-subtle hover:text-black'
                  }`}
                >
                  {item.label}
                </AppLink>
              );
            })}
          </nav>

          {/* Zone 3: Right Utility Controls + Persistent Prominent SOS */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 xl:gap-2.5">
            <div ref={langRef} className="relative hidden sm:block">
              <button
                type="button"
                aria-expanded={langOpen}
                aria-haspopup="true"
                aria-label={t.common.languageLabel}
                onClick={() => setLangOpen((prev) => !prev)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-strong bg-white px-2.5 text-[13px] font-semibold text-black [&_svg]:text-black hover:bg-surface-subtle cursor-pointer cc-transition whitespace-nowrap shrink-0 xl:px-3 xl:text-sm"
              >
                <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{language === 'en' ? 'EN' : 'ने'}</span>
              </button>
              {langOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-2 w-36 rounded-2xl border border-border bg-surface p-1.5 shadow-[var(--cc-shadow-md)]"
                >
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={language === 'en'}
                    onClick={() => {
                      setLanguage('en');
                      setLangOpen(false);
                    }}
                    className={`flex min-h-10 w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium cursor-pointer cc-transition ${
                      language === 'en'
                        ? 'bg-brand-soft text-brand-strong'
                        : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                    }`}
                  >
                    <span>{t.common.english}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={language === 'ne'}
                    onClick={() => {
                      setLanguage('ne');
                      setLangOpen(false);
                    }}
                    className={`flex min-h-10 w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium cursor-pointer cc-transition ${
                      language === 'ne'
                        ? 'bg-brand-soft text-brand-strong'
                        : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                    }`}
                  >
                    <span>{t.common.nepali}</span>
                  </button>
                </div>
              ) : null}
            </div>

            {configured && loading ? (
              <div
                aria-hidden="true"
                className="h-10 w-10 shrink-0 rounded-xl border border-border bg-surface-subtle"
              />
            ) : user ? (
              <>
                <NotificationBell />
                <AccountMenu />
              </>
            ) : (
              <div className="hidden items-center gap-1.5 lg:flex xl:gap-2">
                <AppLink
                  to="/signin"
                  variant="ghost"
                  size="sm"
                  className="lg:px-2.5 xl:px-3.5"
                >
                  {t.nav.signIn}
                </AppLink>

                <AppLink
                  to="/register"
                  variant="outline"
                  size="sm"
                  className="lg:px-3 xl:px-3.5"
                >
                  {t.nav.register}
                </AppLink>
              </div>
            )}

            {/* Persistent Prominent SOS Emergency Button (Desktop & Mobile) */}
            <button
              type="button"
              onClick={() => setSosOpen(true)}
              aria-label={sosLabel}
              className="inline-flex min-h-10 sm:min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emergency px-3 xl:px-4 text-sm font-bold text-white [&_svg]:text-white shadow-[var(--cc-shadow-sm)] hover:bg-emergency-hover active:translate-y-px cursor-pointer cc-transition whitespace-nowrap"
            >
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>SOS</span>
            </button>

            <button
              type="button"
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-drawer"
              aria-label={mobileOpen ? t.common.closeMenu : t.common.openMenu}
              onClick={() => setMobileOpen((prev) => !prev)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-strong bg-white text-black [&_svg]:text-black hover:bg-surface-subtle cursor-pointer cc-transition lg:hidden"
            >
              {mobileOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileOpen ? (
          <nav
            id="mobile-nav-drawer"
            aria-label={t.nav.mobileNavigation}
            className="max-h-[calc(100svh-4rem)] overflow-y-auto border-t border-border bg-surface px-4 pb-6 pt-3 lg:hidden"
          >
            <div className="flex flex-col gap-1">
              {primaryLinks.map((item) => {
                const active = isActivePath(currentPath, item.to);
                return (
                  <AppLink
                    key={item.to}
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-11 items-center rounded-xl px-3.5 py-2 text-base cc-transition ${
                      active
                        ? 'bg-brand font-semibold text-on-brand'
                        : 'font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </AppLink>
                );
              })}

              <AppLink
                to="/emergency"
                aria-current={isActivePath(currentPath, '/emergency') ? 'page' : undefined}
                className="mt-1 flex min-h-11 items-center gap-2 rounded-xl bg-emergency-soft px-3.5 py-2 text-base font-semibold text-emergency"
              >
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.nav.emergency}</span>
              </AppLink>
            </div>

            <div className="mt-4 border-t border-border pt-3">
              <p className="mb-1.5 px-1 text-xs font-semibold text-ink-muted">
                {t.nav.services}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {mobileSecondaryLinks.map((item) => {
                  const active = isActivePath(currentPath, item.to);
                  return (
                    <AppLink
                      key={item.to}
                      to={item.to}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-10 items-center rounded-xl px-3 py-2 text-sm font-medium ${
                        active
                          ? 'bg-brand-soft text-brand-strong'
                          : 'bg-canvas text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                      }`}
                    >
                      {item.label}
                    </AppLink>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 border-t border-border pt-4">
              <p className="mb-2 px-1 text-xs font-medium text-ink-muted">
                {t.common.languageLabel}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={language === 'en'}
                  onClick={() => setLanguage('en')}
                  className={`min-h-11 rounded-xl border px-3 text-sm font-medium cursor-pointer cc-transition ${
                    language === 'en'
                      ? 'border-brand bg-brand-soft text-brand-strong'
                      : 'border-border bg-surface text-ink-secondary'
                  }`}
                >
                  {t.common.english}
                </button>
                <button
                  type="button"
                  aria-pressed={language === 'ne'}
                  onClick={() => setLanguage('ne')}
                  className={`min-h-11 rounded-xl border px-3 text-sm font-medium cursor-pointer cc-transition ${
                    language === 'ne'
                      ? 'border-brand bg-brand-soft text-brand-strong'
                      : 'border-border bg-surface text-ink-secondary'
                  }`}
                >
                  {t.common.nepali}
                </button>
              </div>
            </div>

            {user ? (
              <div className="mt-4 grid grid-cols-2 gap-2">
                {!loading ? (
                  <AppLink to={dashboardRoute} variant="primary" size="md">
                    {dashboardLabel}
                  </AppLink>
                ) : (
                  <div aria-hidden="true" className="min-h-11 rounded-xl bg-surface-subtle" />
                )}
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="min-h-11 rounded-xl border border-emergency/35 bg-emergency-soft px-4 text-sm font-semibold text-emergency cursor-pointer"
                >
                  {p2.accountMenu.signOut}
                </button>
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-2">
                <AppLink to="/signin" variant="outline" size="md">
                  {t.nav.signIn}
                </AppLink>
                <AppLink to="/register" variant="primary" size="md">
                  {t.nav.register}
                </AppLink>
              </div>
            )}
          </nav>
        ) : null}
      </header>

      <SosModal open={sosOpen} onClose={() => setSosOpen(false)} />
    </>
  );
}
