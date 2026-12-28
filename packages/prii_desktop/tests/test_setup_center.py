"""Fresh-machine tests for UI-only setup state, repair, and diagnostics."""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from prii_desktop import DesktopConfig
from prii_desktop.setup_center import (
    SetupBridge,
    application_support_dir,
    configure,
    default_workspace_dir,
    diagnostics,
    read_state,
    render_setup_html,
    setup_complete,
)


def _config(tmp_path: Path) -> DesktopConfig:
    dist = tmp_path / "bundle" / "frontend" / "dist"
    dist.mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html>", encoding="utf-8")
    icon = tmp_path / "bundle" / "assets" / "branding" / "icon-256.png"
    icon.parent.mkdir(parents=True)
    icon.write_bytes(b"png")
    return DesktopConfig(
        app_title="Test App",
        app_id="Test App",
        app_import="unused:app",
        repo_root=tmp_path / "bundle",
        dist_dir=dist,
        icon_path=icon,
        state_dir=tmp_path / "support",
        data_env_var="TEST_APP_DATA_HOME",
        brand_accent="#0573e4",
        brand_accent_strong="#075fb1",
    )


def test_macos_application_support_path(tmp_path):
    config = DesktopConfig(
        app_title="Skywatcher",
        app_id="Skywatcher",
        app_import="unused:app",
        repo_root=tmp_path,
        dist_dir=tmp_path,
    )
    assert application_support_dir(
        config, platform="darwin", home=tmp_path
    ) == tmp_path / "Library" / "Application Support" / "Skywatcher"


def _support_config(tmp_path):
    return DesktopConfig(
        app_title="Skywatcher",
        app_id="Skywatcher",
        app_import="unused:app",
        repo_root=tmp_path,
        dist_dir=tmp_path,
    )


def test_linux_support_dir_ignores_relative_or_empty_xdg_config_home(tmp_path):
    for value in ("", "   ", "relative/config", "./cfg"):
        assert application_support_dir(
            _support_config(tmp_path), platform="linux", home=tmp_path, environ={"XDG_CONFIG_HOME": value}
        ) == tmp_path / ".config" / "Skywatcher"


def test_linux_support_dir_uses_absolute_xdg_config_home(tmp_path):
    assert application_support_dir(
        _support_config(tmp_path), platform="linux", home=tmp_path, environ={"XDG_CONFIG_HOME": "/etc/../cfg/"}
    ) == Path("/cfg") / "Skywatcher"


def test_windows_support_dir_follows_windows_rules_on_any_host(tmp_path):
    absolute = application_support_dir(
        _support_config(tmp_path), platform="win32", home=tmp_path,
        environ={"LOCALAPPDATA": r"C:\Users\op\AppData\Local"},
    )
    assert str(absolute).startswith("C:") and str(absolute).endswith("Skywatcher")
    unc = application_support_dir(
        _support_config(tmp_path), platform="win32", home=tmp_path,
        environ={"LOCALAPPDATA": r"\\srv\share\local"},
    )
    assert "srv" in str(unc) and str(unc).endswith("Skywatcher")
    for value in ("", r"AppData\Local", "/posix-only", r"\rooted", "C:relative"):
        assert application_support_dir(
            _support_config(tmp_path), platform="win32", home=tmp_path, environ={"LOCALAPPDATA": value}
        ) == tmp_path / "AppData" / "Local" / "Skywatcher"


def test_fresh_setup_creates_workspace_and_atomic_record(tmp_path):
    config = _config(tmp_path)
    workspace = tmp_path / "chosen workspace"
    state = configure(config, workspace)

    assert setup_complete(config)
    assert read_state(config) == state
    assert json.loads((tmp_path / "support" / "setup.json").read_text()) == state
    assert all((workspace / name).is_dir() for name in ("data", "exports", "logs"))
    assert not list((tmp_path / "support").glob(".setup-*.json"))
    assert Path(os.environ["PRII_DATA_HOME"]) == workspace.resolve()
    assert Path(os.environ["TEST_APP_DATA_HOME"]) == workspace.resolve()


def test_invalid_or_old_state_returns_to_first_run(tmp_path):
    config = _config(tmp_path)
    path = tmp_path / "support" / "setup.json"
    path.parent.mkdir(parents=True)
    path.write_text('{"setup_version": 0}', encoding="utf-8")
    assert read_state(config) is None
    assert setup_complete(config) is False


def test_diagnostics_cover_bundle_icon_workspace_and_state(tmp_path):
    config = _config(tmp_path)
    checks = diagnostics(config)
    by_label = {check["label"]: check for check in checks}
    assert by_label["Application interface"]["status"] == "pass"
    assert by_label["App icon"]["status"] == "pass"
    assert by_label["Workspace"]["status"] == "pass"
    assert by_label["Setup record"]["status"] == "info"


def test_diagnostics_unchanged_without_a_doctor_manifest(tmp_path):
    """Regression guard: a producer with no `.federation/doctor-checks.json`
    yet (every producer except the one this feature first lands in) must see
    exactly the same 5-item diagnostics list as before this integration."""
    config = _config(tmp_path)
    checks = diagnostics(config)
    assert [c["label"] for c in checks] == [
        "Self-contained runtime",
        "Application interface",
        "App icon",
        "Workspace",
        "Setup record",
    ]


def test_diagnostics_appends_federation_doctor_checks_when_manifest_present(tmp_path):
    """When the target repo declares a doctor manifest, its results are
    appended after the 5 bundle checks -- additive, never replacing them."""
    # prii_doctor is optional: setup_center returns no doctor rows without it.
    # Producers run this suite from their desktop CI, and most do not install it.
    pytest.importorskip("prii_doctor")
    config = _config(tmp_path)
    fed_dir = config.repo_root / ".federation"
    fed_dir.mkdir(parents=True, exist_ok=True)
    (fed_dir / "doctor-checks.json").write_text(
        json.dumps(
            {
                "schema_version": "prii.doctor-checks/v1",
                "repository": "test/repo",
                "checks": [
                    {
                        "id": "some_manual_source",
                        "diagnosability_class": "not-automatable",
                        "check": {"type": "manual"},
                        "last_known_state": {"as_of": "2026-01-01", "note": "test fixture"},
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    checks = diagnostics(config)
    labels = [c["label"] for c in checks]
    assert labels[:5] == [
        "Self-contained runtime",
        "Application interface",
        "App icon",
        "Workspace",
        "Setup record",
    ]
    assert labels[5:] == ["some_manual_source"]
    assert checks[5]["status"] == "info"


def test_diagnostics_survives_a_broken_doctor_manifest(tmp_path, monkeypatch, caplog):
    """A malformed manifest must not break the setup screen -- it degrades
    to logging at debug level and returning the 5 original checks only."""
    config = _config(tmp_path)
    fed_dir = config.repo_root / ".federation"
    fed_dir.mkdir(parents=True, exist_ok=True)
    (fed_dir / "doctor-checks.json").write_text("{not valid json", encoding="utf-8")

    checks = diagnostics(config)
    assert [c["label"] for c in checks] == [
        "Self-contained runtime",
        "Application interface",
        "App icon",
        "Workspace",
        "Setup record",
    ]


def test_setup_html_is_accessible_and_has_no_command_line_step(tmp_path):
    document = render_setup_html(_config(tmp_path))
    assert '<html lang="en">' in document
    assert 'role="status"' in document
    assert 'aria-live="polite"' in document
    assert "prefers-reduced-motion" in document
    assert "No Terminal, Python, Node.js, or Git installation required." in document
    assert "python desktop/setup.py" not in document


def test_bridge_picker_apply_repair_and_return(tmp_path):
    config = _config(tmp_path)
    chosen = tmp_path / "picker choice"
    bridge = SetupBridge(config, choose_directory=lambda _current: chosen)
    assert bridge.choose_workspace() == str(chosen)

    state = bridge.apply(str(chosen))
    assert state["configured"] is True
    assert bridge.completed.is_set()

    repaired = bridge.repair()
    assert repaired["workspace"] == str(chosen.resolve())
    assert repaired["diagnostics"][-1]["status"] == "pass"
    assert bridge.return_to_app() is False


def test_running_app_setup_saves_and_requests_restart(tmp_path):
    config = _config(tmp_path)
    restarts: list[bool] = []
    bridge = SetupBridge(config, restart_app=lambda: restarts.append(True))
    bridge.set_app_url("http://127.0.0.1:12345")

    state = bridge.apply(str(tmp_path / "new workspace"))

    assert state["can_return"] is True
    assert restarts == [True]
    assert "Save & Restart App" in render_setup_html(config)


def test_recommended_workspace_is_stable(tmp_path):
    config = _config(tmp_path)
    assert default_workspace_dir(config) == tmp_path / "support" / "Workspace"


def test_bridge_retry_requests_restart_only_when_available(tmp_path):
    config = _config(tmp_path)
    assert SetupBridge(config).retry() is False
    calls = []
    bridge = SetupBridge(config, restart_app=lambda: calls.append(1))
    restarted = bridge.retry()
    assert restarted is True
    assert calls == [1]
    assert bridge.retry() is False  # repeated retry cannot spawn another process
    assert calls == [1]


def test_retry_concurrent_requests_only_dispatch_once(tmp_path):
    from concurrent.futures import ThreadPoolExecutor

    config = _config(tmp_path)
    calls = []
    bridge = SetupBridge(config, restart_app=lambda: calls.append(True))
    with ThreadPoolExecutor(max_workers=12) as pool:
        results = list(pool.map(lambda _: bridge.retry(), range(24)))
    assert results.count(True) == 1
    assert len(calls) == 1


def test_retry_exception_allows_recovery_without_stale_lock(tmp_path):
    config = _config(tmp_path)
    calls = []

    def restart():
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("restart scheduling failed")

    bridge = SetupBridge(config, restart_app=restart)
    with pytest.raises(RuntimeError, match="restart scheduling failed"):
        bridge.retry()
    assert bridge.retry() is True
    assert bridge.retry() is False
    assert len(calls) == 2
