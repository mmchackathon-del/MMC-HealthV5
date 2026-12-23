import React, { useState } from 'react';
import { Accessibility } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Header } from './Header';
import { Footer } from './Footer';
import { AccessibleModal, ToastViewport } from '../ui/Overlay';
import { Button, Emergency102Button } from '../ui/Button';
import { PortalGuideWidget } from '../shared/PortalGuideWidget';
import { NotificationPopupViewport } from '../notifications/NotificationPopupViewport';

export function Layout({ children }: { children: React.ReactNode }) {
  const { currentPath, t, p2, easyMode, setEasyMode } = useApp();
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const isMessagesRoute = currentPath === '/messages';

  return (
    <div
      className={`flex flex-col bg-canvas text-ink ${
        isMessagesRoute ? 'h-svh overflow-hidden' : 'min-h-svh'
      }`}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-brand focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white"
      >
        {t.common.skipToContent}
      </a>
      <Header />
      {easyMode ? (
        <div
          role="region"
          aria-label={p2.accountMenu.easyMode}
          className="shrink-0 border-b border-brand/30 bg-brand-soft"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
            <div className="flex items-center gap-2 text-sm font-medium text-brand-strong">
              <Accessibility className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{p2.easyMode.bannerLabel}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Emergency102Button
                to="/emergency"
                size="sm"
                label={`${t.nav.emergency} 102`}
              />
              <Button variant="outline" size="sm" onClick={() => setConfirmExitOpen(true)}>
                {p2.easyMode.exitButton}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      <main
        id="main-content"
        className={`flex-1 ${
          isMessagesRoute ? 'flex min-h-0 flex-col overflow-hidden' : ''
        }`}
      >
        {children}
      </main>
      {!isMessagesRoute && <Footer />}
      {!isMessagesRoute && <PortalGuideWidget />}
      <NotificationPopupViewport />
      <ToastViewport />

      <AccessibleModal
        open={confirmExitOpen}
        onClose={() => setConfirmExitOpen(false)}
        title={p2.easyMode.confirmExitTitle}
      >
        <p className="text-sm leading-relaxed text-ink-secondary">
          {p2.easyMode.confirmExitBody}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button
            variant="primary"
            onClick={() => {
              setEasyMode(false);
              setConfirmExitOpen(false);
            }}
          >
            {p2.easyMode.confirmYes}
          </Button>
          <Button variant="outline" onClick={() => setConfirmExitOpen(false)}>
            {p2.easyMode.confirmNo}
          </Button>
        </div>
      </AccessibleModal>
    </div>
  );
}
