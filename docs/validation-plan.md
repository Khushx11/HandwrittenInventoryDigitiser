# Real-photo validation plan

## Research question

How accurately and reliably does SheetProof extract and verify handwritten stocktake rows from naturally photographed sheets, and how much human review is required before export?

## Collection and split

Secure written permission for capture, storage and benchmark use. Keep identifiable stock records and photo metadata local. Assign coded sheets, writers, sessions and devices. Record lighting (daylight, warm indoor light, shadows, glare), paper (white, cream, coloured, strong and faint rules), writing (neat, cursive, faint, crowded and crossed out), capture (flat, skewed, curled, partially cropped and handheld), and sheet length (short, medium, long). Include at least two phone models and a scanner. Use naturally photographed sheets for the primary results. Publish composite and procedural stress results separately. Label controlled degradations of real photographs as secondary stress experiments.

Plan for at least 60 distinct sheets across at least three collection sessions. Reserve at least 30 sheets for the final test. Assign original sheets and all their recaptures as a group before tuning. Group by writer and capture session for the held-out test where the collection supports it. Check duplicate hashes and near-duplicates across the split. If subgroup counts are small, publish denominators and treat those results as exploratory.

## Annotation and adjudication

Two reviewers independently mark row boxes and SKU and quantity cells on the original image. Preserve the page identifier, ordered row ID and crop coordinates. Record SKU as a string, quantity as a non-negative integer or explicit blank/unreadable, crossed-out or duplicate exclusions, and the expected printed total separately. Use source evidence for all values. A third reviewer adjudicates disagreements and records the reason. Freeze and hash the annotation file, manifest, recognition settings and threshold before scoring the held-out set.

## Measures

| Measure | Scoring unit |
| --- | --- |
| Exact row, SKU and quantity accuracy | Match predictions to ordered source rows by overlap. Missing eligible rows count as errors. Score blank and zero separately. |
| Missed and extra rows | Divide missed rows by reference rows, and unmatched predictions by all predictions. |
| Residual error and review workload | Report wrong quantities, wrong SKUs and exact-row errors among unflagged predictions alongside their denominators and share flagged. |
| Reconciliation and export correctness | Compare confirmed totals, state, approved records, SKU strings, exclusions and revision identifiers with the adjudicated ledger. |
| Human workload | Capture time, total handling time per sheet, correction time per flagged row and number of operator interventions. |

Use sheet-level bootstrap intervals for aggregate results and name the clustering unit. Report the counts behind each percentage. If rare false accepts are too sparse for a meaningful upper bound, expand sampling before a go decision. Treat missed rows and a falsely reconciled sheet as separate failure modes. Distinguish raw extraction from final approved output.

## Physical capture protocol

On iPhone and Android record phone model, OS, browser and exact app version. Exercise rear-camera selection, grant/deny/revoke, native cancellation, upload fallback, portrait and landscape, handedness, handheld and propped capture, daylight and indoor lighting, near-limit files, EXIF rotation, partial page edges, manual corners and capture during active extraction. Verify that both crops remain visible when editing a row. Record attempts, usable captures, retakes, time to usable image and warning precision and recall against independent quality labels. A loopback URL points to the device hosting the browser. Use a host-local setup on the test device where supported, or document that browser-to-host physical capture could not be tested in this build.

## Sustained concurrency protocol

Use 20 or more sheets with two tabs in the same browser profile for at least 60 minutes. Alternate same-sheet and different-sheet actions, force reloads and transient request failures, and attempt exports during and after a concurrent edit. Compare the final revisions with an external action log. Record lost updates, stale exports blocked, recovery failures, duplicate warnings and memory at baseline, 30 and 60 minutes. Two devices over a local network require a separately authorised shared-access deployment and are outside the current loopback setup.

## Pre-registered pilot gates

Freeze these proposed gates with the pilot owner before collection. Target at least 90% exact row accuracy on held-out photos, no more than 2% wrong quantities among unflagged rows by a one-sided 95% upper confidence bound, and no more than 50% of eligible rows flagged. Compare median handling time with a manually entered control and target at least a 15% reduction. Require zero stale exports, zero lost approvals and zero incorrect reconciled states in the stress run. Target at least 95% usable phone captures within two attempts per tested device. Report insufficient evidence when the sample cannot support a gate. Explicit approval remains required throughout.
