"""Publish rich text and a plain-text fallback on desktop clipboards."""

from __future__ import annotations

import ctypes as C
import sys
from tkinter import Misc


def copy_formatted(window: Misc, source: str, rtf: str) -> None:
    """Copy one document in both clipboard formats."""
    if sys.platform == "darwin":
        _copy_macos(source.encode("utf-8"), rtf.encode("ascii"))
    elif sys.platform == "win32":
        _copy_windows(window.winfo_id(), source, rtf)
    else:
        window.clipboard_clear()
        window.clipboard_append(rtf, type="text/rtf")
        window.clipboard_append(source, type="UTF8_STRING")
        window.clipboard_append(source, type="STRING")
        window.update_idletasks()


def _copy_macos(source: bytes, rtf: bytes) -> None:
    # Use AppKit directly so both representations belong to the same item.
    kit = C.CDLL("/System/Library/Frameworks/AppKit.framework/AppKit")
    objc = C.CDLL("/usr/lib/libobjc.A.dylib")
    pointer = C.c_void_p
    objc.objc_getClass.argtypes = [C.c_char_p]
    objc.objc_getClass.restype = pointer
    objc.sel_registerName.argtypes = [C.c_char_p]
    objc.sel_registerName.restype = pointer
    msg = C.CFUNCTYPE(pointer, pointer, pointer)(("objc_msgSend", objc))
    data_msg = C.CFUNCTYPE(pointer, pointer, pointer, C.c_char_p, C.c_size_t)(
        ("objc_msgSend", objc)
    )
    set_data = C.CFUNCTYPE(C.c_bool, pointer, pointer, pointer, pointer)(
        ("objc_msgSend", objc)
    )
    write = C.CFUNCTYPE(C.c_bool, pointer, pointer, pointer)(("objc_msgSend", objc))
    send_void = C.CFUNCTYPE(None, pointer, pointer)(("objc_msgSend", objc))
    sel = objc.sel_registerName
    pool = msg(objc.objc_getClass(b"NSAutoreleasePool"), sel(b"new"))
    try:
        item = msg(objc.objc_getClass(b"NSPasteboardItem"), sel(b"new"))
        try:
            for name, value in (
                ("NSPasteboardTypeRTF", rtf),
                ("NSPasteboardTypeString", source),
            ):
                kind = pointer.in_dll(kit, name)
                data = data_msg(
                    objc.objc_getClass(b"NSData"),
                    sel(b"dataWithBytes:length:"),
                    value,
                    len(value),
                )
                if not set_data(item, sel(b"setData:forType:"), data, kind):
                    raise OSError("Could not prepare the clipboard item.")
            array = C.CFUNCTYPE(pointer, pointer, pointer, pointer)(
                ("objc_msgSend", objc)
            )(objc.objc_getClass(b"NSArray"), sel(b"arrayWithObject:"), item)
            board = msg(objc.objc_getClass(b"NSPasteboard"), sel(b"generalPasteboard"))
            if not board:
                raise OSError("The macOS pasteboard is unavailable.")
            clear = C.CFUNCTYPE(C.c_ssize_t, pointer, pointer)(("objc_msgSend", objc))
            clear(board, sel(b"clearContents"))
            if not write(board, sel(b"writeObjects:"), array):
                raise OSError("Could not write to the macOS pasteboard.")
        finally:
            send_void(item, sel(b"release"))
    finally:
        send_void(pool, sel(b"drain"))


def _copy_windows(window: int, source: str, rtf: str) -> None:
    # Clipboard memory belongs to Windows only after SetClipboardData succeeds.
    libraries = C.windll  # type: ignore[attr-defined]
    user = libraries.user32
    kernel = libraries.kernel32
    pointer = C.c_void_p
    user.GetAncestor.argtypes = [pointer, C.c_uint]
    user.GetAncestor.restype = pointer
    user.RegisterClipboardFormatW.argtypes = [C.c_wchar_p]
    user.RegisterClipboardFormatW.restype = C.c_uint
    user.OpenClipboard.argtypes = [pointer]
    user.SetClipboardData.argtypes = [C.c_uint, pointer]
    user.SetClipboardData.restype = pointer
    kernel.GlobalAlloc.argtypes = [C.c_uint, C.c_size_t]
    kernel.GlobalAlloc.restype = pointer
    kernel.GlobalLock.argtypes = [pointer]
    kernel.GlobalLock.restype = pointer
    kernel.GlobalUnlock.argtypes = [pointer]
    kernel.GlobalFree.argtypes = [pointer]
    kernel.GlobalFree.restype = pointer
    rich = user.RegisterClipboardFormatW("Rich Text Format")
    if not rich:
        raise OSError("Could not register the RTF clipboard format.")
    items: dict[int, int] = {}
    try:
        plain = source.replace("\r\n", "\n").replace("\r", "\n").replace("\n", "\r\n")
        for kind, payload in (
            (rich, rtf.encode("ascii") + b"\0"),
            (13, (plain + "\0").encode("utf-16-le")),
        ):
            handle = kernel.GlobalAlloc(0x0002, len(payload))  # GMEM_MOVEABLE
            if not handle:
                raise OSError("Could not allocate clipboard memory.")
            items[kind] = handle
            address = kernel.GlobalLock(handle)
            if not address:
                raise OSError("Could not access clipboard memory.")
            try:
                C.memmove(address, payload, len(payload))
            finally:
                kernel.GlobalUnlock(handle)

        if not user.OpenClipboard(user.GetAncestor(window, 2) or window):
            raise OSError("The clipboard is in use. Try copying again.")
        try:
            if not user.EmptyClipboard():
                raise OSError("Could not clear the clipboard.")
            for kind in tuple(items):
                if not user.SetClipboardData(kind, items[kind]):
                    raise OSError("Could not write to the Windows clipboard.")
                del items[kind]
        finally:
            user.CloseClipboard()
    finally:
        for handle in items.values():
            kernel.GlobalFree(handle)
