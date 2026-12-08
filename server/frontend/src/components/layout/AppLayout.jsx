import React, { useMemo } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import {
  FederationAppShell, FederationLocaleToggle, useFederationLocale, useFederationShellLabels,
} from "@pr-federation/react";
import NotificationBell from "@/components/notifications/NotificationBell";
import ThemeToggle from "@/components/shared/ThemeToggle";
import { CommandPaletteProvider, CommandPaletteTrigger } from "@/components/command/CommandPalette";
import { NAV_GROUPS } from "@/lib/nav";
import { localeSwitchEnabled } from "@/i18n";

// The shared shell does not know about the router: it is told the current
// path and draws each entry through this.
function renderLink({ item, active, href, ...anchor }) {
  return <Link to={href} {...anchor} />;
}

// The Hub's layout is the federation shell (docs/FEDERATION_GUI_STANDARD.md
// §4) with the Hub's content in its slots. Navigation, the skip link, the
// current-page marker and the small-screen bottom bar all come from the shell;
// a page is added to the navigation in lib/nav.js and nowhere else.
export default function AppLayout() {
  const { pathname } = useLocation();
  const { t } = useFederationLocale();
  const shellLabels = useFederationShellLabels();
  // The navigation registry resolves its labels with this.
  const labelContext = useMemo(() => ({ t }), [t]);
  return (
    <CommandPaletteProvider>
      <FederationAppShell
        nav={NAV_GROUPS}
        current={pathname}
        renderLink={renderLink}
        focusMainOnNavigate
        labelContext={labelContext}
        {...shellLabels}
        header={(
          <>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold tracking-wide">TheHub</p>
              <p className="truncate text-[11px] uppercase tracking-wider text-muted-foreground">
                {t("layout.tagline")}
              </p>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {localeSwitchEnabled() ? <FederationLocaleToggle /> : null}
              <NotificationBell />
              <ThemeToggle />
            </div>
          </>
        )}
        navHeader={<CommandPaletteTrigger />}
        navFooter={(
          <p className="text-[11px] leading-snug text-muted-foreground">
            {t("layout.footer")}
          </p>
        )}
        // The offline client (offline/offline-client.js) writes the passive
        // shell status into this element. It stays empty in a normal build.
        statusBar={<div data-offline-status-host className="px-3 py-0.5 empty:hidden" />}
      >
        <div className="mx-auto w-full max-w-[1600px] sm:px-2 lg:px-4 sm:py-2">
          <Outlet />
        </div>
      </FederationAppShell>
    </CommandPaletteProvider>
  );
}
