"""Smoke-test the packaged desktop app before publishing its installer."""

import ctypes
import os
import plistlib
import subprocess
import sys
import tempfile
from pathlib import Path


def verify_macos(installer: Path) -> None:
    with tempfile.TemporaryDirectory() as directory:
        folder = Path(directory)
        mount = folder / "disk"
        subprocess.run(
            ["hdiutil", "attach", "-readonly", "-nobrowse", "-mountpoint",
             str(mount), str(installer)],
            check=True,
        )
        try:
            app = mount / "Pseudocode PrettyPrint.app" / "Contents"
            assert (mount / "Applications").readlink() == Path("/Applications")
            with (app / "Info.plist").open("rb") as plist_file:
                metadata = plistlib.load(plist_file)
            icon = metadata["CFBundleIconFile"]
            assert icon == "icon.icns", icon
            subprocess.run(
                ["iconutil", "-c", "iconset", str(app / "Resources" / icon),
                 "-o", str(folder / "AppIcon.iconset")],
                check=True,
            )
            assert (folder / "AppIcon.iconset" / "icon_512x512@2x.png").is_file()
            assert (folder / "AppIcon.iconset" / "icon_16x16.png").is_file()
            subprocess.run(
                ["codesign", "--verify", "--deep", "--strict", str(app.parent)],
                check=True,
            )
            verify_startup(app / "MacOS" / metadata["CFBundleExecutable"])
        finally:
            subprocess.run(["hdiutil", "detach", str(mount)], check=True)


def verify_windows(installer: Path) -> None:
    with tempfile.TemporaryDirectory(dir=os.environ.get("RUNNER_TEMP")) as directory:
        installed = Path(directory) / "PrettyPrint"
        subprocess.run(
            [str(installer), "/S", f"/D={installed}"],
            check=True,
            timeout=180,
        )
        executables = [
            file for file in installed.glob("*.exe")
            if not file.name.lower().startswith("uninstall")
        ]
        assert len(executables) == 1, executables
        executable = executables[0]
        read_icons = ctypes.windll.shell32.ExtractIconExW
        read_icons.argtypes = (
            ctypes.c_wchar_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p,
            ctypes.c_uint,
        )
        read_icons.restype = ctypes.c_uint
        count = read_icons(str(executable), -1, None, None, 0)
        assert 0 < count < 0xFFFFFFFF, "The installed executable has no icon resources"
        verify_startup(executable)


def verify_startup(executable: Path) -> None:
    subprocess.run([str(executable), "--verify-startup"], check=True, timeout=60)


if __name__ == "__main__":
    installer = Path(sys.argv[1]).resolve()
    if sys.platform == "darwin":
        verify_macos(installer)
    elif sys.platform == "win32":
        verify_windows(installer)
    else:
        raise SystemExit("Installer checks need macOS or Windows.")
