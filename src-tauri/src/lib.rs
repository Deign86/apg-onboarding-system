//! APG Intern Systems' native side: one window showing the app's pages (client/dist-desktop). The pages talk to
//! Keystone's Firebase themselves, with the Firebase SDK; this side keeps no records, no keys and no server, and
//! gives the pages nothing of the computer beyond what a browser tab has, except setting their own window's title bar
//! to light or dark (capabilities/default.json).

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("APG Intern Systems could not start");
}
