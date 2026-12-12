# DESIGN

Tokens (globals.css): paper, surface, ink, muted, line, signal, warn, bad. Use only these colors via bg-paper, text-ink, text-muted, border-line, bg-signal, text-bad, etc.
Type: font-display (Bricolage Grotesque) for headings and big numbers; default body is Noto Sans with Devanagari fallback.
Layout: single column, max-w-4xl, px-5 on mobile and sm:px-8 above. Lists with divide-y, not cards or tables. Must work at 360px with no horizontal scroll.
Status: signal = healthy, warn = paused, bad = failing. Plain-language labels, sentence case, no all-caps labels.
Motion: only the blip-in on the status strip. Respect prefers-reduced-motion. Visible focus rings.
Copy: say what happened and what to do next. Empty states explain how the page fills.
