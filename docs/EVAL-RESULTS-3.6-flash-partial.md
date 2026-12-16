# Evaluation results

Model: gemini-3.6-flash. Run: 2026-12-15T05:41:23.459Z.
Deadlines judged as of 2026-12-09. Pipeline: keyword filter, then classifier.
Examples scored: 7 of 12 (stopped early: rate limit).

| Group | Examples | Alert precision | Alert recall | TP/FP/FN/TN | Internship precision | Internship recall |
| --- | --- | --- | --- | --- | --- | --- |
| All | 7 | 100.0% | 100.0% | 5/0/0/2 | 100.0% | 100.0% |
| Real pages | 0 | n/a | n/a | 0/0/0/0 | n/a | n/a |
| Synthetic | 7 | 100.0% | 100.0% | 5/0/0/2 | 100.0% | 100.0% |

"Alert" means an internship that is still open on the evaluation date. "Internship" includes closed ones.

Keyword filter: skipped 1 examples without calling the model; internships wrongly skipped: 0 (should be 0).

Field accuracy on 5 correctly detected open internships:
- title exact 100.0%, title contains-match 100.0%
- deadline text exact 100.0%
- apply link correct 100.0% (3 expected), links invented where none existed: 0

| Category | Examples | Correct alert decision |
| --- | --- | --- |
| open_internship | 5 | 100.0% |
| program_marketing_only | 1 | 100.0% |
| substring_trap | 1 | 100.0% |

Misclassified examples: 0

Not scored because of errors: synthetic/pos-01.txt (MODEL_TIMEOUT), synthetic/pos-03.txt (MODEL_TIMEOUT), synthetic/pos-07.txt (MODEL_TIMEOUT), synthetic/neg-03.txt (MODEL_TIMEOUT), synthetic/neg-04.txt (MODEL_RATE_LIMITED)
