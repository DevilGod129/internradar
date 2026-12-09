
# Evaluation Dataset — Labeling Rules

## Positive Example

A text chunk announcing a currently open internship or trainee program with a named role or program.

A deadline and application link are optional.

## Negative Examples

- **program_marketing_only:** Describes an internship program but does not announce an open application.
- **closed_internship:** Refers to a past internship, an expired application, or a closed position.
- **full_time_role:** Announces a full-time job without an internship.
- **substring_trap:** Contains words such as "international" or "internal" that include the letters "intern" but do not refer to internships.
- **boilerplate_news:** Contains unrelated menus, footer text, company news, or general website content.

## General Rules

- Judge only the text in the provided chunk.
- Do not assume an internship is open just because a company offers internships.
- Each example must be a short chunk of approximately 3–30 lines.
- Skip examples when the correct label is unclear.
- Do not include personal names, email addresses, or phone numbers.
- Real examples must come from actual careers pages.
- Synthetic examples must never be presented as real examples.
