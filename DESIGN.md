---
version: alpha
name: Alpha Premier Attendance
description: Gold, black and white interface for an RFID attendance kiosk, a live attendance view and an admin console.
colors:
  black: "#090a09"
  surface: "#151613"
  surface-raised: "#1d1c17"
  surface-input: "#0f100e"
  ink: "#f6f2e9"
  muted: "#aaa79e"
  quiet: "#9a968c"
  gold: "#c6a254"
  gold-bright: "#e1c477"
  gold-soft: "#8d753e"
  line: "#3a3426"
  line-bright: "#66532d"
  border: "{colors.line}"
  success: "#98d2a8"
  danger: "#efaa92"
  glass-edge: "rgba(198, 162, 84, .2)"
  scrollbar-thumb: "#3a3426"
  scrollbar-thumb-hover: "#8d753e"
  scrollbar-track: "#0d0e0c"
typography:
  poppins:
    fontFamily: Poppins
  orbitron:
    fontFamily: Orbitron
  fs-12:
    fontSize: 0.75rem
  fs-13:
    fontSize: 0.8125rem
  fs-14:
    fontSize: 0.875rem
  fs-16:
    fontSize: 1rem
  fs-20:
    fontSize: 1.25rem
  fs-28:
    fontSize: 1.75rem
  fs-40:
    fontSize: 2.5rem
  fs-60:
    fontSize: 3.75rem
rounded:
  sm: 4px
  md: 8px
  lg: 12px
components:
  button-primary:
    backgroundColor: "{colors.gold}"
    rounded: "{rounded.md}"
    height: 34px
  button-outline:
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: 34px
omitted:
  - spacing
---

## Overview

Alpha Premier Attendance is the front-desk RFID time-in system: a kiosk that interns tap, a live attendance view, and an admin console for corrections, payroll, users and backups. The design direction is minimalist and elegant: warm black surfaces, warm white text, gold as the single accent, and soft glass for depth instead of heavy 3D.

## Colors

Use gold as the only accent. Use gold for borders, table headings and section kickers; gold-bright for active states, times, links and focus rings; and gold-soft for quiet outlines.

Reserve danger (a soft coral) for destructive actions, errors and amounts that reduce pay. Use success for completed and active states.

Colour messages by meaning: success in gold with a tick, information in grey, errors in coral.

Set body text in ink on black. Use muted or quiet for secondary text.

### Light theme

Settings → Theme offers Dark (the default), Light and Match computer. The choice is kept per computer and shared by APG Onboard, APG Certify and APG Daily Progress (`client/src/theme.ts`; the colours of both themes are in `client/src/theme.css`). Light is the same system on warm paper:

- The page is `#f2eee5`. Panels are `#fbf9f4`; raised panels, fields and pop-ups are white.
- Ink is `#1f1c16`, muted `#5d584d` and quiet `#6b665a`.
- Gold used as text, icons, borders or focus rings darkens to `#8a6820` (gold) and `#735513` (gold-bright), so it keeps 4.5:1 on paper. Success, danger and amber text darken the same way (`#2e7a46`, `#b0432a`, `#8f5f0a`).
- Gold as a filled shape (the primary button, badges, the chosen day, a switch that is on) stays the bright gold with dark text in both themes. Those use the `--fill-*` tokens.
- Lines are a shade darker than the paper (`#ddd3bf`). Shadows are warm brown, at about a quarter of the dark theme's strength.
- Artwork and paper keep their own colours in either theme: the ID card, the certificate canvas and the print sheet.

Write a palette colour as its theme token (`var(--ink)`, or `text-(--ink)` in Tailwind), never as a literal, so both themes follow it.

## Typography

Use Poppins for all interface text. Use Orbitron only for the brand name, the clock and the kiosk greeting. Headings are Poppins semibold.

Set badges, counts and small times in Poppins with tabular numerals.

Every APG app uses the same six sizes:
- fs-12: small labels and table text
- fs-13: body on the admin pages
- fs-14: body on the intern's page and Daily Progress
- fs-16: section headings
- fs-20: page titles
- fs-28: large titles

The kiosk greeting is larger (fs-40 and fs-60), because it is read from across a room. fs-12 is the floor.

## Icons

Use Lucide icons at 16px beside words and 20px on their own, all at a line weight of 1.75, which `theme.css` sets once. Mark a box that finds things with a magnifier.

## Layout

Design first for a 1920×1080 laptop at 150% Windows scaling. Every kiosk state, admin tab and pop-up must fit that window without page scroll.

Put page headers directly on the background, closed by one fading gold hairline instead of an enclosing box.

Keep toolbars to one row: the filters or fields, then the main action, then secondary actions, with any helper text as one quiet line underneath.

Stack panels into a single column on tablets and phones.

Take spaces from one scale: 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32, 40 px. Space groups things: 6 between a label and its field, 8 to 12 between things that belong together, 16 to 24 between groups. A panel's words start the same distance from its edge as its heading.

## Elevation & Depth

Raise panels with glass: a translucent dark gradient over a backdrop blur, a glass-edge border, a faint top highlight and a deep soft shadow.

Give the gold thumb of switches and tabs a soft vertical gradient and a thin light top line, so it reads as slightly glassy rather than flat or bevelled.

## Shapes

Use rounded.lg for panels, cards, tables and pop-ups, rounded.md for buttons, fields and other controls, and rounded.sm for what sits inside a control. Keystone uses the same three, so a part that looks the same works the same in every APG app. In CSS they are `--radius-lg`, `--radius-md` and `--radius-sm`. The ID card keeps its own corner, because it is drawn like the printed one.

Draw gold lines in three strengths: `--edge-soft` divides inside a panel, `--edge` outlines a panel or a quiet control, and `--edge-strong` marks what is hovered or picked. Don't write a new opacity.

Make mode switches and the admin tab bar full pills, with a round thumb that slides between options.

## Components

Give each view one gold filled button for its main action. Every other action is a gold outline button or quiet gold text.

Disabled buttons dim and do not react on hover.

Show row status as a coloured dot and a word.

Give every pop-up the same design:
- destructive confirmations are coral, and the confirm button names its action;
- Escape closes the pop-up, Tab stays inside it, and focus returns to what opened it.

Show routine results as short notes in the corner, and keep problems inline next to their cause.

While a list loads, show placeholder rows. If it fails, show a "Couldn't load" line with Retry.

## Motion

Animate only transform and opacity, using the shared soft ease. Entrances are a short fade-up.

Selection highlights slide between options instead of jumping.

With reduced motion, loops stop and changes are instant.

## Do's and Don'ts

- Do keep one accent per view.
- Don't set any text below 12px.
- Don't let any page scroll sideways.
- Don't show table status as capsule pills.
