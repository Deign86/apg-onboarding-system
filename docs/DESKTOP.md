# APG Intern Systems, the desktop app

APG Intern Systems is the interns' systems as one program installed on each computer, modelled on the other APG apps
Keystone opens (the attendance tracker, the ID Maker, Alpha Branding Studio): a Tauri desktop app with installers on
this repository's GitHub releases, signed in with a **Keystone account**, keeping its records in **Keystone's Firebase
project**. So it works the same on every computer that has it, and no office computer has to be on.

<p align="center">
  <img src="screenshots/desktop-systems.png" width="760" alt="APG Intern Systems: Choose a system, after signing in with a Keystone account" />
</p>

## What is in it

| System | In the desktop app | Records |
| --- | --- | --- |
| APG Daily Progress | Yes | Keystone's Firebase, `keystone/apg/isys_progress` |
| APG Onboard | Next | Still on the office computer (`npm start`) |
| APG Certify | After Onboard | Still on the office computer |

Onboard and Certify keep their records in SQLite files on the office computer, behind about 9,000 lines of server code,
so each moves over in a change of its own. Until then their cards say so, and the web version keeps running as before.

## How it works

- **The app** (`src-tauri/`) is one window showing the pages in `client/dist-desktop` (`client/desktop.html`,
  `client/src/desktop/`). The pages talk to Firebase themselves with the Firebase SDK. The native side keeps no records,
  keys or server, and gives the pages nothing of the computer beyond what a browser tab has.
- **Signing in** (`client/src/desktop/cloud.ts`) is a Keystone account: an email and password the CEO made in Keystone's
  User Accounts. A sign-in opens the records only when it is a member of APG's records (`keystone/apg/members/{uid}`),
  as in Keystone and the attendance tracker. "Forgot your password" sends Firebase's reset email, the same one Keystone
  sends. The sign-in stays on the computer until Sign out.
- **APG Daily Progress** (`client/src/progress/`) is the same screens as the web version, with the same saving
  (`services/sync.ts`): one records file with a version, saved a few seconds after each change, and a save that never
  overwrites what another computer saved since (the person chooses). On the desktop the file is kept in Firestore
  (`services/firebaseBackend.ts`): a `head` document naming the version, who saved it and when, and the version's
  text in parts of at most 300,000 characters (`v{n}p{i}`), since a document holds at most 1 MiB. A save writes the
  new parts and moves the head in one transaction, refused when the head moved since the page opened the records.
- **The interns** come from the ID register Keystone and the ID Maker keep (`keystone/apg/idreg`), as the attendance
  tracker takes them: each intern card issued in the last six months, by employee ID, name and first role.
- **Who may read and write** is decided by Keystone's `firestore.rules` (Keystone docs/adr/0070): any member reads and
  saves these records; a save names its own member; nobody removes the head; someone who is not a member sees nothing.

## Getting it

Keystone's **Intern Systems** shortcut on Home opens the app, installs it from the latest release when the computer
does not have it, and shows "Update to …" when a newer release is out. Without Keystone, download the installer for the
computer from the latest release: `…_x64-setup.exe` on Windows, `…_aarch64.dmg` on an Apple-silicon Mac,
`…_x64.dmg` on an Intel Mac. The app is not code-signed, so Windows SmartScreen and macOS ask on first open, as for the
other APG apps.

## Releasing

1. The release builds against Keystone's project, `apg-keystone`, with the web config of Keystone's web app written in
   `.github/workflows/release.yml`. It names the project and is not a secret. To build against another project, set
   repository variables of the same names (Settings › Secrets and variables › Actions › **Variables**).
2. Keystone's `firestore.rules` with the `isys_progress` rules must be published to the project
   (`firebase deploy --only firestore:rules` from Keystone), or every save is refused.
3. Push a tag: `git tag v0.1.1 && git push origin v0.1.1`. `.github/workflows/release.yml` builds Windows and both Macs
   and publishes the release once all three installers are attached.

## Developing

```bash
npm install
# Keystone's project, or the emulators with a demo project:
VITE_FIREBASE_API_KEY=… VITE_FIREBASE_PROJECT_ID=… VITE_FIREBASE_APP_ID=… npm run desktop
```

`npm run desktop` opens the app with the pages served on port 5183 (`npm run dev:desktop -w client` serves them alone,
in a browser at http://localhost:5183/desktop.html). With `VITE_FIREBASE_PROJECT_ID=demo-…`,
`VITE_FIREBASE_AUTH_EMULATOR=127.0.0.1:9099` and `VITE_FIREBASE_FIRESTORE_EMULATOR=127.0.0.1:8085` the pages use the
Firebase emulators instead (Keystone's `e2e.firebase.json` starts them with Keystone's rules). `npm run build:desktop`
builds the installer for this computer. Linux needs WebKitGTK (`libwebkit2gtk-4.1-dev`) to build.
