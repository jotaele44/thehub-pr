"""Launch a PRII producer as a local desktop window (shared runtime).

Starts uvicorn on a free localhost port in a background thread, waits for the
backend health endpoint, then opens a native window (pywebview) — showing a
"starting…" splash until the backend is ready. Falls back to the default browser
when pywebview is unavailable.

Ported verbatim from the per-repo ``desktop/launch.py``; the only difference is
that the app title, health path, the ASGI app, and the single-instance lock file
arrive via ``DesktopConfig`` instead of module-level imports. Entry point:
``launch(config)``.

Flags (from ``sys.argv``):
  --no-window   serve only; print the URL and block (Ctrl+C to stop)
  --browser     skip pywebview and open the default browser
  --route PATH  open the window/browser on a client route (e.g. /launcher)
  --launchpad   show the Launch Pad even when it was set to be skipped
  --skip-launchpad  open straight into the app with the stored choices
  --guest / --operator  access mode for --browser and --no-window starts
  --setup       open the native Setup & Diagnostics center
  --repair      open Setup & Diagnostics with the existing workspace selected
  --smoke       start, verify health, exit 0 (used by CI and setup checks)
"""

from __future__ import annotations

import contextlib
import html
import json
import os
import socket
import sys
import threading
import time
import traceback
import urllib.request
from pathlib import Path

from .appserver import make_desktop_app
from .config import DesktopConfig
from .menus import MenuController, install_native_menus, pywebview_menu
from .launchpad import (
    DesktopBridge,
    Session,
    apply_session,
    headless_session,
    launchpad_spec,
    render_launchpad_html,
    route_from_argv,
    scrub_managed_environment,
    session_url,
    should_show,
    stored_session,
)
from .setup_center import (
    SetupBridge,
    application_support_dir,
    apply_environment,
    render_setup_html,
    setup_complete,
)

STARTUP_GRACE_SECONDS = 40.0


def _ensure_streams() -> None:
    for name in ("stdout", "stderr"):
        if getattr(sys, name, None) is None:
            setattr(sys, name, open(os.devnull, "w"))  # noqa: SIM115


def log(message: str) -> None:
    """Write a diagnostic without allowing logging to break control flow."""
    stream = sys.stdout
    if stream is None:
        return
    try:
        stream.write(f"{message}\n")
        stream.flush()
    except Exception:  # noqa: BLE001 - logging is best-effort
        pass


def display_url(base: str, argv: list[str]) -> str:
    if "--route" in argv:
        value_index = argv.index("--route") + 1
        if value_index >= len(argv) or argv[value_index].startswith("--"):
            raise SystemExit("--route requires a PATH value (e.g. --route /launcher)")
        return base + "/" + argv[value_index].lstrip("/")
    return base


def _pid_alive(pid: int) -> bool:
    """Perform a non-destructive process-liveness check."""
    if os.name == "nt":
        import ctypes

        process_query_limited_information = 0x1000
        still_active = 259
        kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
        handle = kernel32.OpenProcess(
            process_query_limited_information,
            False,
            pid,
        )
        if not handle:
            return False
        try:
            code = ctypes.c_ulong()
            if not kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
                return False
            return code.value == still_active
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return True


def _health_ok(health_url: str) -> bool:
    try:
        with urllib.request.urlopen(health_url, timeout=1) as response:
            return response.status == 200
    except Exception:  # noqa: BLE001 - unreachable means not reusable
        return False


def running_instance_base(lock_file: Path) -> str | None:
    """Return a live prior instance origin and clear stale locks."""
    try:
        data = json.loads(lock_file.read_text(encoding="utf-8"))
        pid = int(data["pid"])
        base = data["base"]
        health = data["health"]
        born = float(data["born"])
    except Exception:  # noqa: BLE001 - absent or invalid lock means no instance
        return None
    starting = (time.time() - born) < STARTUP_GRACE_SECONDS
    if _pid_alive(pid) and (_health_ok(health) or starting):
        return base
    lock_file.unlink(missing_ok=True)
    return None


def write_lock(
    lock_file: Path, base: str, health_url: str, mode: str | None = None
) -> None:
    payload = json.dumps(
        {
            "pid": os.getpid(),
            "base": base,
            "health": health_url,
            "born": time.time(),
            # The Launch Pad access mode of the running session, so a second
            # start can say what it is attaching to. Never a credential.
            "mode": mode,
        }
    )
    with contextlib.suppress(Exception):
        lock_file.write_text(payload, encoding="utf-8")


def running_instance_mode(lock_file: Path) -> str | None:
    """The access mode a running instance recorded, if any."""
    try:
        mode = json.loads(lock_file.read_text(encoding="utf-8")).get("mode")
    except Exception:  # noqa: BLE001 - absent or invalid lock
        return None
    return mode if mode in ("guest", "operator") else None


def clear_lock(lock_file: Path) -> None:
    lock_file.unlink(missing_ok=True)


def restart_process(
    lock_file: Path, argv: list[str], extra: tuple[str, ...] = ()
) -> None:
    """Restart from the signed app after setup or repair changes."""
    clean_args = [
        arg
        for arg in argv
        if arg not in {"--setup", "--repair", "--launchpad", "--skip-launchpad"}
    ]
    clean_args.extend(extra)

    # The next process starts from the shell's environment, not this session's:
    # a Launch Pad write credential or secret must not survive into it. The copy
    # leaves this process's own environment (which its Guest guard reads per
    # request) untouched until the exec replaces it.
    environment = dict(scrub_managed_environment(dict(os.environ)))

    def restart() -> None:
        time.sleep(0.25)
        clear_lock(lock_file)
        if getattr(sys, "frozen", False):
            exec_args = [sys.executable, *clean_args]
        else:
            exec_args = [sys.executable, sys.argv[0], *clean_args]
        os.execve(sys.executable, exec_args, environment)

    threading.Thread(target=restart, name="app-restart", daemon=True).start()


def reopen_launchpad(lock_file: Path, argv: list[str]) -> None:
    """Restart on the Launch Pad (the in-app "Launch Pad" control).

    Options are environment variables read when the backend is imported, so
    changing them, or the access mode, takes a fresh process.
    """
    restart_process(lock_file, argv, extra=("--launchpad",))


def finish(server, lock_file: Path) -> None:
    clear_lock(lock_file)
    server.should_exit = True
    time.sleep(0.3)
    os._exit(0)


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def start_server(config: DesktopConfig, port: int):
    import uvicorn

    app = make_desktop_app(config)
    uvicorn_config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=port,
        log_level="warning",
    )
    server = uvicorn.Server(uvicorn_config)
    # Diagnostics read back by wait_healthy(); uvicorn.Server has no such fields.
    server.startup_error = None  # type: ignore[attr-defined]

    def run() -> None:
        try:
            server.run()
        except (Exception, SystemExit) as exc:  # surfaced by wait_healthy
            server.startup_error = exc  # type: ignore[attr-defined]

    thread = threading.Thread(target=run, name="uvicorn", daemon=True)
    server.thread = thread  # type: ignore[attr-defined]
    thread.start()
    return server


def wait_healthy(url: str, timeout: float = 30.0, server=None) -> None:
    """Wait for a healthy backend or terminate the current launch path.

    When ``server`` (from :func:`start_server`) is given, a crashed or exited
    server thread fails immediately with its real cause instead of polling out
    the whole timeout.
    """
    deadline = time.monotonic() + timeout
    last_error: Exception | None = None
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as response:
                if response.status == 200:
                    return
        except Exception as exc:  # noqa: BLE001 - retried until deadline
            last_error = exc
        startup_error = getattr(server, "startup_error", None)
        if startup_error is not None:
            raise SystemExit(
                f"Backend stopped during startup: "
                f"{type(startup_error).__name__}: {startup_error}"
            )
        thread = getattr(server, "thread", None)
        if thread is not None and not thread.is_alive():
            raise SystemExit(f"Backend exited before becoming healthy at {url}")
        time.sleep(0.2)
    raise SystemExit(f"Backend did not become healthy at {url}: {last_error}")


_FONT = "-apple-system,Segoe UI,Roboto,sans-serif"
_PAGE_CSS = (
    "html,body{height:100%;margin:0}"
    "body{display:flex;flex-direction:column;align-items:center;"
    f"justify-content:center;font-family:{_FONT};background:#0f172a;color:#e2e8f0;"
    "text-align:center;padding:0 32px}"
    "h1{font-size:17px;margin:0 0 10px}"
    "p{color:#94a3b8;font-size:13px;max-width:34rem}"
    "code{background:#1e293b;padding:2px 6px;border-radius:4px}"
    ".spin{width:34px;height:34px;border:4px solid #334155;border-top-color:#818cf8;"
    "border-radius:50%;animation:s .8s linear infinite;margin-bottom:18px}"
    "@keyframes s{to{transform:rotate(360deg)}}"
)


def _page(body: str) -> str:
    return (
        '<!doctype html><html><head><meta charset="utf-8">'
        f"<style>{_PAGE_CSS}</style></head><body>{body}</body></html>"
    )


def _splash_html(message: str, accent: str = "#818cf8") -> str:
    page = _page(f'<div class="spin"></div><p>Starting {message}…</p>')
    return page.replace("#818cf8", accent)


def _error_html(
    message: str,
    detail: str,
    accent: str = "#2563eb",
    log_path: Path | None = None,
) -> str:
    button = (
        "min-height:44px;border:0;border-radius:8px;padding:10px 16px;"
        f"background:{accent};color:#fff;font:600 14px inherit;cursor:pointer;"
        "margin:0 4px"
    )
    log_note = (
        f'<p style="color:#64748b">Details were saved to '
        f"<code>{html.escape(str(log_path))}</code></p>"
        if log_path is not None
        else ""
    )
    return _page(
        f"<h1>{html.escape(message)} could not start</h1>"
        "<p>The local service did not become ready. Try again, or open Setup "
        "&amp; Diagnostics to check the installation and repair generated "
        "configuration.</p>"
        "<div>"
        f'<button style="{button}" onclick="this.disabled=true;document.body.style.pointerEvents=\'none\';window.pywebview.api.retry().then(ok=>{{if(!ok){{this.disabled=false;document.body.style.pointerEvents=\'auto\'}}}}).catch(()=>{{this.disabled=false;document.body.style.pointerEvents=\'auto\'}})">'
        "Try Again</button>"
        f'<button style="{button}" onclick="window.pywebview.api.open_setup()">'
        "Open Setup &amp; Diagnostics</button></div>"
        f'<p style="color:#64748b">{html.escape(detail)}</p>{log_note}'
    )


def _record_failure(config: DesktopConfig, failure: str) -> Path | None:
    """Append a launch failure to the per-user launcher log (best effort)."""
    try:
        logs = application_support_dir(config) / "logs"
        logs.mkdir(parents=True, exist_ok=True)
        path = logs / "launcher.log"
        stamp = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        with path.open("a", encoding="utf-8") as stream:
            stream.write(f"[{stamp}] {failure}\n")
        return path
    except OSError:
        return None


def start_app(
    config: DesktopConfig,
    lock_file: Path,
    bridge: SetupBridge,
    window,
    argv: list[str],
    runtime: dict[str, object],
    session: Session | None = None,
) -> None:
    """Start the backend and load it, always leaving the window in a visible state.

    ``session`` carries the Launch Pad choices; it is applied to the environment
    before the producer backend is imported, which is the whole point of asking
    first.

    The splash is shown before any slow work (importing the producer backend can
    take a while), and every failure -- including an exception raised while the
    backend is imported -- replaces the page with an error screen. Nothing in
    here may fail silently: this runs on a webview worker thread where an
    uncaught exception would leave the previous page frozen on screen.
    """
    bridge.set_app_url(None)
    window.load_html(_splash_html(config.app_title, config.brand_accent))
    try:
        if not setup_complete(config):
            raise SystemExit(
                "Setup could not be saved. Check that the workspace folder is writable."
            )
        apply_environment(config)
        port = free_port()
        base = f"http://127.0.0.1:{port}"
        url = _session_target(config, base, argv, session)
        write_lock(
            lock_file,
            base,
            base + config.health_path,
            session.mode if session is not None else None,
        )
        server = start_server(config, port)
        runtime["server"] = server
        wait_healthy(base + config.health_path, server=server)
        bridge.set_app_url(url)
        window.load_url(url)
    except (SystemExit, Exception) as exc:
        bridge.mark_start_failed()
        clear_lock(lock_file)
        detail = (
            str(exc)
            if isinstance(exc, SystemExit)
            else f"{type(exc).__name__}: {exc}"
        )
        log(f"backend failed to start: {detail}")
        log_path = _record_failure(config, traceback.format_exc())
        window.load_html(
            _error_html(
                config.app_title,
                detail,
                config.brand_accent_strong,
                log_path=log_path,
            )
        )


def _session_target(
    config: DesktopConfig,
    base: str,
    argv: list[str],
    session: Session | None,
) -> str:
    """Apply ``session`` to the environment and return the URL to open."""
    spec = launchpad_spec(config)
    if spec is None or session is None:
        return display_url(base, argv)
    query = apply_session(spec, session)
    return session_url(base, session.start_route, query)


def _install_menus(
    config: DesktopConfig,
    spec,
    bridge: DesktopBridge,
    window,
    lock_file: Path,
    argv: list[str],
    holder: dict[str, MenuController],
) -> list:
    """Build the menu bar and the macOS-only Dock and right-click menus.

    Menus are a convenience: any failure here is written to the launcher log and
    leaves the window exactly as it was before menus existed.
    """

    def note(message: str) -> None:
        log(message)
        _record_failure(config, message)

    try:
        controller = MenuController(
            config,
            spec,
            window=lambda: window,
            app_url=lambda: bridge.app_url,
            open_setup=bridge.open_setup,
            open_launchpad=bridge.open_launchpad if spec is not None else None,
            restart=lambda: restart_process(lock_file, argv),
            record=note,
        )
        holder["controller"] = controller
        controller.native = install_native_menus(controller, note)
        controller.watch_window(window, context_menu=controller.native is not None)
        return pywebview_menu(controller.menu_bar(), controller.run)
    except Exception as exc:  # noqa: BLE001
        holder.pop("controller", None)
        note(f"menu: not installed: {type(exc).__name__}: {exc}")
        return []


def _run_window(config: DesktopConfig, lock_file: Path, argv: list[str]) -> None:
    """Run first-launch setup, the Launch Pad, and the producer in one window."""
    import webview

    show_setup = (
        not setup_complete(config)
        or "--setup" in argv
        or "--repair" in argv
    )
    declaration_error: str | None = None
    try:
        spec = launchpad_spec(config)
        show_pad = should_show(config, argv)
    except ValueError as exc:
        # A broken declaration is a producer bug, not a missing pywebview: say so
        # in the window instead of falling back to the browser.
        spec, show_pad = None, False
        declaration_error = invalid_declaration_message(exc)
    menu_holder: dict[str, MenuController] = {}
    bridge = DesktopBridge(
        config,
        argv=argv,
        restart_app=lambda: restart_process(lock_file, argv),
        reopen_launchpad=(
            (lambda: reopen_launchpad(lock_file, argv)) if spec is not None else None
        ),
        menus=lambda: menu_holder.get("controller"),
    )
    if show_pad:
        bridge.await_launch()
    initial_html = (
        render_setup_html(config)
        if show_setup
        else render_launchpad_html(config)
        if show_pad
        else _splash_html(config.app_title, config.brand_accent)
    )
    window = webview.create_window(
        config.app_title,
        html=initial_html,
        js_api=bridge,
        width=1280,
        height=860,
        min_size=(760, 560),
    )
    bridge.bind_window(window)
    menu_bar = _install_menus(config, spec, bridge, window, lock_file, argv, menu_holder)
    runtime: dict[str, object] = {}
    window_closed = threading.Event()

    def on_closed() -> None:
        window_closed.set()
        bridge.completed.set()
        bridge.launch_requested.set()

    window.events.closed += on_closed

    def on_ready() -> None:
        if declaration_error is not None:
            log(declaration_error)
            window.load_html(
                _error_html(
                    config.app_title,
                    declaration_error,
                    config.brand_accent_strong,
                    log_path=_record_failure(config, declaration_error),
                )
            )
            return
        if show_setup:
            bridge.completed.wait()
            if window_closed.is_set():
                return
        session = None
        if show_pad:
            # Setup's "Save" already returned the window to the Launch Pad.
            bridge.launch_requested.wait()
            if window_closed.is_set():
                return
            session = bridge.session()
        elif spec is not None:
            session = stored_session(config, spec)
            requested = route_from_argv(argv)
            if requested:
                session.start_route = requested
        start_app(config, lock_file, bridge, window, argv, runtime, session)

    webview.start(on_ready, menu=menu_bar)
    server = runtime.get("server")
    if server is not None:
        finish(server, lock_file)
    clear_lock(lock_file)


def invalid_declaration_message(exc: Exception) -> str:
    return (
        f"The Launch Pad declaration (LAUNCHPAD in desktop/config.py) is invalid: "
        f"{exc}. Check it with: python -m prii_desktop launchpad --check"
    )


def _block_until_interrupt(server, lock_file: Path) -> None:
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        finish(server, lock_file)


def launch(config: DesktopConfig, argv: list[str] | None = None) -> None:
    """Run the producer described by ``config`` as a desktop app."""
    _ensure_streams()
    root = str(Path(config.repo_root).resolve())
    if root not in sys.path:
        sys.path.insert(0, root)

    argv = list(sys.argv[1:] if argv is None else argv)
    args = set(argv)
    state_dir = application_support_dir(config)
    state_dir.mkdir(parents=True, exist_ok=True)
    lock_file = state_dir / ".running"

    if not (args & {"--smoke", "--no-window"}):
        existing = running_instance_base(lock_file)
        if existing:
            import webbrowser

            target = display_url(existing, argv)
            log(f"{config.app_title} is already running; opening {target}")
            mode = running_instance_mode(lock_file)
            if mode == "operator":
                log(
                    "The running session is in Operator mode. Its write credential "
                    "stays with the original window, so changes made from the "
                    "browser are refused; use that window, or close it and start "
                    "again."
                )
            elif mode == "guest":
                log("The running session is a read-only Guest session.")
            webbrowser.open(target)
            return

    if "--browser" not in args and not (args & {"--smoke", "--no-window"}):
        try:
            _run_window(config, lock_file, argv)
            return
        except Exception as exc:  # noqa: BLE001 - fall back to browser
            log(f"pywebview unavailable ({exc}); opening the default browser.")

    try:
        launchpad_spec(config)
    except ValueError as exc:
        raise SystemExit(invalid_declaration_message(exc)) from exc
    apply_environment(config)
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    url = display_url(base, argv)
    headless = headless_session(config, argv)
    if headless is not None:
        # No page to ask on: honour stored options, and an explicit
        # --guest/--operator. An exported shell variable still wins.
        spec, session = headless
        query = apply_session(spec, session, override=False)
        if "--route" not in args:
            url = session_url(base, session.start_route, query)
        elif query:
            url = session_url(url, "/", query)
    if not (args & {"--smoke", "--no-window"}):
        write_lock(
            lock_file,
            base,
            base + config.health_path,
            headless[1].mode if headless is not None else None,
        )
    server = start_server(config, port)

    if "--smoke" in args:
        def watchdog() -> None:
            time.sleep(60)
            os._exit(2)

        threading.Thread(
            target=watchdog,
            name="smoke-watchdog",
            daemon=True,
        ).start()
        try:
            wait_healthy(base + config.health_path)
            log(f"smoke ok: {base}{config.health_path}")
            code = 0
        except (SystemExit, Exception) as exc:
            log(f"smoke failed: {exc}")
            code = 1
        server.should_exit = True
        time.sleep(0.3)
        os._exit(code)

    if "--no-window" in args:
        wait_healthy(base + config.health_path)
        log(f"{config.app_title} running at {url} (Ctrl+C to stop)")
        _block_until_interrupt(server, lock_file)
        return

    import webbrowser

    wait_healthy(base + config.health_path)
    webbrowser.open(url)
    log(f"{config.app_title} running at {url} — close this window/Ctrl+C to stop.")
    _block_until_interrupt(server, lock_file)
