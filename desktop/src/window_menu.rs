//! Alt+Space on Windows.
//!
//! Alt+Space opens a window's own menu: Restore, Move, Size, Minimize,
//! Maximize, Close. With the keyboard in the page, WebView2 takes the keys
//! and answers with a menu for its inner window, where Maximize, Move and
//! Size are greyed out or do nothing. This gives the keys to the app's real
//! window instead, so the menu is the one that works.

use tauri::WebviewWindow;
use webview2_com::AcceleratorKeyPressedEventHandler;
use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_KEY_EVENT_KIND, COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN,
};
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, SC_KEYMENU, WM_SYSCOMMAND};

/// The space bar's virtual-key code.
const VK_SPACE: u32 = 0x20;
/// In a key message's `lParam`: the key was already down (this is a repeat).
const KEY_WAS_DOWN: i32 = 1 << 30;

/// Make Alt+Space in `window`'s page open the window's menu.
pub fn install(window: &WebviewWindow) -> tauri::Result<()> {
    // A window handle is a pointer, which cannot cross threads as one.
    let hwnd = window.hwnd()?.0 as isize;
    window.with_webview(move |webview| {
        let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
            let mut key = 0;
            let mut lparam = 0;
            unsafe {
                args.KeyEventKind(&mut kind)?;
                args.VirtualKey(&mut key)?;
                args.KeyEventLParam(&mut lparam)?;
                // A "system" key is one pressed with Alt held.
                if kind == COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN && key == VK_SPACE {
                    // Kept from WebView2 every time, so its own menu never shows.
                    args.SetHandled(true)?;
                    // A key held down repeats; only the first press opens the menu.
                    if lparam & KEY_WAS_DOWN == 0 {
                        // What Windows itself sends a window for Alt+Space.
                        // Posted rather than sent, so the menu opens once this
                        // callback has returned to WebView2.
                        PostMessageW(
                            Some(HWND(hwnd as _)),
                            WM_SYSCOMMAND,
                            WPARAM(SC_KEYMENU as usize),
                            LPARAM(b' ' as isize),
                        )?;
                    }
                }
            }
            Ok(())
        }));
        let mut token = 0;
        let added = unsafe {
            webview
                .controller()
                .add_AcceleratorKeyPressed(&handler, &mut token)
        };
        if let Err(e) = added {
            tracing::warn!("Alt+Space will not open the window menu: {e}");
        }
    })
}
