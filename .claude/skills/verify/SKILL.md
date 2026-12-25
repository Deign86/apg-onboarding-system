---
name: verify
description: Run APG Onboard, Certify and Daily Progress with made-up data and check a change the way HR and interns use it. Use after any change to the screens, servers, shared rules or bridge, before calling it done or opening a pull request.
---

# Verify the APG intern systems

Tests alone don't show that a screen works. Run the checks, then drive the part you changed.

## 1. Checks

```bash
npm ci
npm run typecheck
npm test
npm run build
```

## 2. Start it on made-up data

**Never verify on the real `data/` folder**: it holds interns' medical certificates and clearances. Point every app at an
empty temporary folder. Stop any copy that is already using ports 4310, 4320, 4330 or 5180-5182 only if you started it.

Run this whole block as **one** command, in the background. Your shell may forget `export`ed settings between commands, and
without them the apps open the real `data/` folder.

```bash
export V=$(mktemp -d) &&
export APG_DATA_DIR=$V APG_CERTIFY_DATA_DIR=$V/certify APG_PROGRESS_DATA_DIR=$V/progress APG_BRIDGE_KEY_FILE=$V/bridge.key APG_HOST=127.0.0.1 &&
echo "Temporary folder: $V" &&
npm run seed &&  # one demo HR account and six made-up interns
npm run dev      # keeps running
```

In PowerShell, set the same names with `$env:APG_DATA_DIR = "..."`, also in the same command as `seed` and `dev`.

**Before you open a page, read the output.** The seed must say "Added 6 placeholder interns", and all three `Data folder:`
lines must show the temporary folder's name (`tmp.` and random letters; Windows writes the start of the path differently).
If not, stop the servers at once and touch nothing.

| App | Address |
| --- | --- |
| Onboard | http://localhost:5180 |
| Certify | http://localhost:5181 |
| Daily Progress | http://localhost:5182 |

Sign in at Onboard with **Use demo account**, then **Sign in**. One sign-in opens all three (`/systems`).

## 3. Drive it in a real browser

Use the browser tool you have. Do the rows your change touches, and always the first one.

| Flow | Do | Expect |
| --- | --- | --- |
| Smoke | Sign in, open all three apps | Each opens signed in; no console errors, no failed requests |
| Checklist | `/interns/2` (Maria): tick **Physical copy** on the CV card, then reload | "2 of 5 complete" becomes "3 of 5", and stays after the reload |
| Upload | On Endorsement Letter, choose a text file renamed `.pdf`, then a real PDF | The fake is refused ("accepts PDF, JPG or PNG files only", a 400); the real one is taken |
| Intern link | **Intern link** on the record, open it in a signed-out window 390 px wide | The intern's own page, no sideways scroll, no stored files shown |
| Link safety | Open `/submit/` with a made-up token; request `/api/interns` signed out | "This link no longer works"; 401 |
| Certificate | In Certify: Certificate of Completion, tick Juan S. Dela Cruz, **Open in editor** | His name, dates, 486 hours and course are filled in; **Issue certificate** is off while his Google reviews are 0 of 2 |

Look at a screenshot of every screen you changed, in dark and light mode if you touched styles. Compare it with
`DESIGN.md`.

If you changed a flow that isn't in the table, drive it too, and add its row in the same pull request.

## 4. Clean up and report

Stop the servers you started and delete the temporary folder. Say what you ran and what you saw, for example "typecheck,
tests and build pass; ticked a physical copy, 2 of 5 became 3 of 5 and stayed after a reload". Name anything you could
not check. The desktop installers are built only in CI.
