# Evaluation results

Model: gemini-3.5-flash-lite. Run: 2026-12-15T05:32:22.364Z.
Deadlines judged as of 2026-12-09. Pipeline: keyword filter, then classifier.
Examples scored: 26 of 26.

| Group | Examples | Alert precision | Alert recall | TP/FP/FN/TN | Internship precision | Internship recall |
| --- | --- | --- | --- | --- | --- | --- |
| All | 26 | 100.0% | 100.0% | 8/0/0/18 | 100.0% | 100.0% |
| Real pages | 12 | n/a | n/a | 0/0/0/12 | 100.0% | 100.0% |
| Synthetic | 14 | 100.0% | 100.0% | 8/0/0/6 | 100.0% | 100.0% |

"Alert" means an internship that is still open on the evaluation date. "Internship" includes closed ones.

Keyword filter: skipped 11 examples without calling the model; internships wrongly skipped: 0 (should be 0).

Field accuracy on 8 correctly detected open internships:
- title exact 100.0%, title contains-match 100.0%
- deadline text exact 100.0%
- apply link correct 100.0% (3 expected), links invented where none existed: 0

| Category | Examples | Correct alert decision |
| --- | --- | --- |
| boilerplate_news | 2 | 100.0% |
| closed_internship | 4 | 100.0% |
| full_time_role | 7 | 100.0% |
| open_internship | 8 | 100.0% |
| program_marketing_only | 3 | 100.0% |
| substring_trap | 2 | 100.0% |

Misclassified examples: 0
