# SearchCraft interface

## Direction
Product: a shipping operations workspace for sellers and administrators.
Character: precise, assured, approachable.
World: parcel routes, dispatch desks, manifests, and a connected living globe.
Moments: a colorful, real 3D logistics world on seller sign-in; clear shipping status and finance charts inside the workspace.
Signature: a fine route line with square origin and circular destination, used sparingly in auth and navigation.

## Interface system
Operate mode. Preserve the navy admin sidebar and light workspace. Use Manrope for labels, headings and data, with tabular figures. Content surfaces are white against #f6f8fa, text #20313f, secondary #576773, accent #087c88, active/hover #06636d, and orange #dc7c31 reserved for the authored scene and meaningful states. Sidebar #122c43. Standard controls are 40px high, 44px on touch; 8px control radius, 12px content radius, 4px spacing grid. Filters align along their control baseline and wrap as complete labeled fields. Tables scroll within their own region, not the page.

## Interaction
Primary buttons use a restrained highlight and offset soft shadow, pressing down 1px. Neutral buttons remain quiet. Icons come from Lucide, 18px and 1.75 stroke in navigation, without ornamental gradient tiles. Use 150ms control transitions. No continuous workspace animation. The auth world is lazy-loaded, caps pixel density, pauses when hidden, respects reduced motion, has a visible pause button, and releases GPU resources on unmount. Mobile sign-in prioritizes the form.

## Review
Review both auth pages, navigation, list/filter screens, details, finance and settings at desktop and mobile widths. Check keyboard focus, validation, empty/error/loading states, expanded navigation and reduced motion. Record external integrations that cannot be exercised without credentials. Never equate a page-load check with a complete live transaction test.

Design process uses Unslop by Damir Sokolovsky (@heydamir), CC BY 4.0, alongside the requested Impeccable, frontend-design, and better-* guidance.
