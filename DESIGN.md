---
name: SearchCraft
description: Connected shipping operations for sellers, administrators and franchise partners
colors:
  primary: "#087c88"
  primary-hover: "#06636d"
  network-navy: "#123b56"
  sidebar-navy: "#122c43"
  metric-teal: "#087580"
  partner-teal: "#086f78"
  freight-orange: "#bd4b0b"
  route-cyan: "#0094a2"
  route-cyan-ink: "#071f2b"
  earnings-gold: "#f4b441"
  earnings-ink: "#173349"
  ink: "#20313f"
  secondary-ink: "#526572"
  white: "#ffffff"
  workspace: "#f6f8fa"
  divider: "#dce5eb"
  input-edge: "#81919d"
typography:
  headline:
    fontFamily: "Manrope UI, Arial, sans-serif"
    fontSize: "28px"
    fontWeight: 750
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Manrope UI, Arial, sans-serif"
    fontSize: "19px"
    fontWeight: 700
  body:
    fontFamily: "Manrope UI, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Manrope UI, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 600
rounded:
  control: "8px"
  content: "12px"
  scene: "16px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.white}"
    rounded: "{rounded.control}"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  content-surface:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.content}"
    padding: "22px"
---

# Design System: SearchCraft

## Overview

**Creative North Star: "The connected dispatch desk"**

SearchCraft is a daily shipping operations workspace. Its established character is precise, assured and approachable: readable records, familiar shipping terminology, clear next actions and a connected logistics world at sign-in. Keep the existing transparent SearchCraft logo and visual identity across seller, admin and franchise experiences.

The full logo palette now forms saturated landmarks in navigation, service summaries and earnings. Detailed tables and forms remain white, so visual richness supports scanning without competing with the task. Franchise work stays in compact workspaces with tabs and detail drawers; international and FTL requests use the same control language.

**Key Characteristics:**
- A navy frame with teal, orange, cyan and gold landmarks.
- Self-hosted Manrope, aligned filters and tabular figures.
- Compact operations screens with contained table scrolling.
- A real, interactive 3D logistics world on authentication screens.

## Colors

### Primary

Teal identifies the main action, links and selected navigation. Its darker hover shade strengthens interactive feedback. Network navy anchors banners, the franchise header and overview summaries; the established sidebar navy remains the admin frame.

### Secondary

Metric teal and partner teal provide rich summary surfaces. Freight orange, route cyan and earnings gold bring the other logo shades into the workspace. Orange and teal surfaces use white text; cyan uses its dark ink and gold uses earnings ink. These metric foreground/background pairs were measured by the implementation task and meet a minimum contrast of 4.64:1.

### Neutral

Ink and secondary ink carry record content on white. The cool workspace background separates white surfaces; dividers group records and input edges identify editable fields. Existing seller/admin theme tokens retain their own semantic status colors.

**The Readable Work Rule.** Use the full brand palette for landmarks and summaries; preserve dark text and white surfaces for dense forms and tables.

## Typography

The project self-hosts Manrope through the CSS family `Manrope UI`, with `font-display: swap`. Use this declared family consistently; do not request an undeclared font name. Page headings in the new workspace use the headline role and become 24px at the mobile breakpoint. Section titles use the title role; labels use sentence case and a clear weight step. Overview figures use 29px tabular numerals, reducing to 24px on mobile. Auth headlines retain the established responsive display scale.

Body copy uses a comfortable reading measure, with explanatory paragraphs capped at 70ch and a line height of 1.65 in the new workspace. Tables retain tabular figures for comparison.

**The One Family Rule.** Hierarchy comes from Manrope's size, weight and spacing, rather than introducing a second decorative face.

## Layout

Use a 4px spacing rhythm. Related controls sit close together; page groups have clear separation. Heading rows and action groups wrap at their own boundaries. Filters align by their control baseline and wrap as complete fields. Tables scroll inside their region, never by making the whole page wider.

The existing admin sidebar is 248px expanded and 72px collapsed, becoming a controlled mobile drawer below 1024px. The franchise workspace uses a navy top bar and a centered content area capped at 1480px. Its desktop content padding is 32px vertically and 36px horizontally, reducing to 24px and 16px on mobile.

New summary rows use four columns, becoming two at 800px. Form grids use two columns with an 18px gap, becoming one at that breakpoint. Seller summary rows retain their established five-, three- and two-column responsive arrangement. Keep partner work in one workspace and admin franchise management in one workspace, with tabs and drawers preserving context.

**The Local Scroll Rule.** Wide records scroll in their table region; controls and page headings remain within the viewport.

## Elevation & Depth

Reading surfaces are flat, separated by a light border and their background. Primary buttons carry a restrained inset highlight and a soft offset shadow, then press down 1px. The new workspace button shadow is `inset 0 1px 0 #ffffff30, 0 2px 4px #123b5626`. The franchise auth action uses a slightly deeper `0 3px 6px #123b5626` shadow. Do not turn this tactile treatment into floating decoration across data surfaces.

## Shapes

Controls use gently curved corners, content panels a broader radius, and the auth scene the broadest radius. Standard controls are at least 40px high, increasing to 44px for touch and mobile; the franchise sign-in action is 48px high. Status tags retain the component library's compact shape. The fine route motif has a square origin and circular destination and appears sparingly.

## Components

### Buttons

Primary actions use teal, white text, the darker hover state and restrained depth. Secondary actions use neutral surfaces. Preserve visible keyboard focus; new workspace focus uses a 2px freight-orange outline offset by 3px. Loading, disabled and error states must remain explicit.

### Inputs and filters

Use white fields, visible input edges and labels above controls. Existing auth fields use 50px minimum height; franchise auth fields use 46px. Preserve accessible names, error messages and natural keyboard order. Native selects need explicit foreground and background colors.

### Status tags

Tags pair a written status with the semantic hue. Green marks approved, verified, paid, delivered and eligible states; orange marks pending or review; red marks rejection, cancellation, suspension, reversal and void states. Never make color the only status cue.

### Surfaces and summaries

Content surfaces use white, one light border, a 12px radius and 22px internal padding, reducing to 16px on mobile. New summary surfaces use the saturated palette with their paired text colors, 22px by 24px padding, and tabular figures. Keep loading, empty and error states within the same workspace region.

### Navigation

The admin sidebar remains collapsible, with teal active entries and consistent Lucide icons. Preserve keyboard focus, mobile focus management and an explicit close control. Franchise navigation uses tabs within its single workspace, with account, documents and help in drawers. Do not add separate franchise pages for each management action.

### Logistics world

Authentication owns the authored motion moment. The real 3D scene is lazy-loaded, pauses when hidden, respects reduced motion, exposes rotation and pause controls, caps pixel density and releases resources on unmount. Mobile sign-in prioritizes the form. Workspaces do not use continuous decorative animation; ordinary controls use short state transitions.

## Do's and Don'ts

### Do:
- **Do** preserve SearchCraft's transparent logo, Manrope and full brand palette.
- **Do** pair each saturated summary surface with its measured text color.
- **Do** align filters, wrap complete controls and contain wide tables.
- **Do** keep loading, empty, error, hover, focus and disabled states visible.
- **Do** identify fictional demonstration records and preserve factual operational copy.

### Don't:
- **Don't** replace the established operations UI with a different template.
- **Don't** use decorative gradients, glows or ornamental icon tiles to create hierarchy.
- **Don't** spread the auth world's continuous animation into daily work screens.
- **Don't** present a quote request as an automated live carrier booking.

Design process incorporates Unslop by Damir Sokolovsky (@heydamir), CC BY 4.0, with the requested Impeccable, frontend-design and better-* guidance.
