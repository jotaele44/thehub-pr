import React from "react";
import { FederationLocaleToggle } from "@pr-federation/react";
import { localeSwitchEnabled } from "@/i18n";

// The frame of the four sign-in pages. They sit outside the app shell, so the
// language switch the shell's header carries is repeated here, behind the same
// staging flag.
export default function AuthLayout({ icon: Icon, title, subtitle, footer, children }) {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center bg-background px-4 py-6">
      {localeSwitchEnabled() ? (
        <div className="w-full max-w-md flex justify-end mb-4">
          <FederationLocaleToggle />
        </div>
      ) : null}
      <div className="w-full max-w-md">
        <div className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-primary mb-4">
            <Icon className="w-7 h-7 text-primary-foreground" aria-hidden="true" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">{title}</h1>
          {subtitle && <p className="text-muted-foreground mt-2">{subtitle}</p>}
        </div>
        <div className="bg-card rounded-2xl shadow-xs border border-border p-8">
          {children}
        </div>
        {footer && (
          <p className="text-center text-sm text-muted-foreground mt-6">{footer}</p>
        )}
      </div>
    </main>
  );
}
