pub fn normalize_soundly_query(query: &str) -> Result<String, String> {
    let normalized = query.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.is_empty() {
        return Err("Soundly search query cannot be empty.".to_string());
    }
    Ok(normalized)
}

#[cfg(target_os = "windows")]
mod platform {
    use std::mem::size_of;
    use std::thread;
    use std::time::Duration;

    use windows::Win32::Foundation::{BOOL, CloseHandle, HWND, LPARAM};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, SendInput, VIRTUAL_KEY,
        VK_A, VK_CONTROL, VK_F, VK_RETURN, VK_V,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetForegroundWindow, GetWindowThreadProcessId, IsWindowVisible, SW_RESTORE,
        SetForegroundWindow, ShowWindow,
    };

    const SOUNDLY_EXE_LOWER: &str = "soundly.exe";

    fn find_soundly_pid() -> Option<u32> {
        // SAFETY: CreateToolhelp32Snapshot / Process32* operate on a valid snapshot handle
        // that is explicitly closed before returning.
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
            let mut entry = PROCESSENTRY32W {
                dwSize: size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };

            let mut found_pid = None;
            if Process32FirstW(snapshot, &mut entry).is_ok() {
                loop {
                    let len = entry
                        .szExeFile
                        .iter()
                        .position(|&ch| ch == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let exe_name = String::from_utf16_lossy(&entry.szExeFile[..len]);
                    if exe_name.eq_ignore_ascii_case(SOUNDLY_EXE_LOWER) {
                        found_pid = Some(entry.th32ProcessID);
                        break;
                    }
                    if Process32NextW(snapshot, &mut entry).is_err() {
                        break;
                    }
                }
            }

            let _ = CloseHandle(snapshot);
            found_pid
        }
    }

    struct EnumContext {
        target_pid: u32,
        found_hwnd: Option<HWND>,
    }

    unsafe extern "system" fn enum_windows_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        // SAFETY: lparam points to a live EnumContext on the caller's stack for the duration
        // of EnumWindows.
        let ctx = unsafe { &mut *(lparam.0 as *mut EnumContext) };
        let mut window_pid: u32 = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, Some(&mut window_pid));
        }

        if window_pid == ctx.target_pid && unsafe { IsWindowVisible(hwnd).as_bool() } {
            ctx.found_hwnd = Some(hwnd);
            return BOOL(0);
        }

        BOOL(1)
    }

    fn find_soundly_hwnd(pid: u32) -> Option<HWND> {
        let mut ctx = EnumContext {
            target_pid: pid,
            found_hwnd: None,
        };
        let lparam = LPARAM((&mut ctx as *mut EnumContext) as isize);
        // SAFETY: enum_windows_proc borrows ctx only synchronously within EnumWindows.
        let _ = unsafe { EnumWindows(Some(enum_windows_proc), lparam) };
        ctx.found_hwnd
    }

    fn key_input(vk: VIRTUAL_KEY, key_up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if key_up {
                        KEYEVENTF_KEYUP
                    } else {
                        Default::default()
                    },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    fn send_inputs(inputs: &[INPUT]) {
        // SAFETY: inputs is a valid slice of initialized Win32 INPUT structs.
        unsafe {
            let _ = SendInput(inputs, size_of::<INPUT>() as i32);
        }
    }

    fn send_ctrl_chord(key: VIRTUAL_KEY) {
        send_inputs(&[
            key_input(VK_CONTROL, false),
            key_input(key, false),
            key_input(key, true),
            key_input(VK_CONTROL, true),
        ]);
    }

    fn send_key(key: VIRTUAL_KEY) {
        send_inputs(&[key_input(key, false), key_input(key, true)]);
    }

    pub fn is_soundly_running() -> bool {
        find_soundly_pid().is_some()
    }

    pub fn focus_and_paste_soundly() -> Result<bool, String> {
        let Some(pid) = find_soundly_pid() else {
            return Ok(false);
        };
        let Some(hwnd) = find_soundly_hwnd(pid) else {
            return Ok(false);
        };

        // SAFETY: Standard guarded Win32 focus-attachment sequence matching ARCHITECTURE.md.
        unsafe {
            let fg_hwnd = GetForegroundWindow();
            let fg_thread = if !fg_hwnd.0.is_null() {
                GetWindowThreadProcessId(fg_hwnd, None)
            } else {
                0
            };
            let current_thread = GetCurrentThreadId();
            let attached = fg_thread != 0
                && fg_thread != current_thread
                && AttachThreadInput(current_thread, fg_thread, true).as_bool();

            let _ = ShowWindow(hwnd, SW_RESTORE);
            let _ = SetForegroundWindow(hwnd);

            if attached {
                let _ = AttachThreadInput(current_thread, fg_thread, false);
            }
        }

        thread::sleep(Duration::from_millis(45));
        send_ctrl_chord(VK_F);
        thread::sleep(Duration::from_millis(45));
        send_ctrl_chord(VK_A);
        send_ctrl_chord(VK_V);
        thread::sleep(Duration::from_millis(20));
        send_key(VK_RETURN);

        Ok(true)
    }
}

#[cfg(not(target_os = "windows"))]
mod platform {
    pub fn is_soundly_running() -> bool {
        false
    }

    pub fn focus_and_paste_soundly() -> Result<bool, String> {
        Ok(false)
    }
}

pub fn is_soundly_running() -> bool {
    platform::is_soundly_running()
}

pub fn focus_and_paste_soundly() -> Result<bool, String> {
    platform::focus_and_paste_soundly()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_soundly_query_collapses_whitespace_and_rejects_blank() {
        assert_eq!(
            normalize_soundly_query("  metal   door\tslam \n").expect("valid query"),
            "metal door slam"
        );
        assert!(normalize_soundly_query("   ").is_err());
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn non_windows_fallback_reports_standby_and_copied() {
        assert!(!is_soundly_running());
        assert!(!focus_and_paste_soundly().expect("fallback should succeed"));
    }
}
