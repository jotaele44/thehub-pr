import React, { useMemo } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import {
  FederationAppShell, FederationLocaleToggle, FederationSidebarSettings, useFederationLocale, useFederationShellLabels,
  useFederationSidebar,
} from "@pr-federation/react";
import { Search } from "lucide-react";
import NotificationBell from "@/components/notifications/NotificationBell";
import ThemeToggle from "@/components/shared/ThemeToggle";
import { CommandPaletteProvider, CommandPaletteTrigger, useCommandPalette } from "@/components/command/CommandPalette";
import { NAV_GROUPS } from "@/lib/nav";
import { localeSwitchEnabled } from "@/i18n";

// The shared shell does not know about the router: it is told the current
// path and draws each entry through this.
function renderLink({ item, active, href, ...anchor }) {
  return <Link to={href} {...anchor} />;
}

// The pill floating at the bottom of the glass sidebar: search (the command
// palette) and the sidebar settings, which hold the opacity slider.
function SidebarDock() {
  const { open } = useCommandPalette();
  const sidebar = useFederationSidebar();
  // The full-screen mobile sidebar sits above the palette, so it steps aside.
  const search = () => {
    if (sidebar.mobile) sidebar.setOpen(false);
    open();
  };
  return (
    <div className="fd-pill">
      <button type="button" className="fd-pill__button" aria-label="Open command palette" aria-keyshortcuts="Control+K Meta+K" onClick={search}>
        <Search aria-hidden="true" width={20} height={20} />
      </button>
      <FederationSidebarSettings />
    </div>
  );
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
        moreHeader={<CommandPaletteTrigger />}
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
        sidebarStorageKey="fd-sidebar:thehub-pr"
        navDock={<SidebarDock />}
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
