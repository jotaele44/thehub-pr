import React from 'react';
import { FederationLocaleProvider } from '@pr-federation/react';
import { HUB_REPO, messages } from '@/i18n';

// Wraps a component under test in the Hub's language provider. Tests start in
// English unless they pass `locale`, and each one gets a clean saved choice.
export function HubLocale({ locale = 'en', children }) {
  window.localStorage.removeItem(`fd-locale:${HUB_REPO}`);
  return (
    <FederationLocaleProvider repo={HUB_REPO} defaultLocale={locale} messages={messages}>
      {children}
    </FederationLocaleProvider>
  );
}
