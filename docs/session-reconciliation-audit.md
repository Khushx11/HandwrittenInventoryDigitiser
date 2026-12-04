# Session and reconciliation audit

The audit covers the loopback application, one browser profile and its SQLite workspace. See [final status](final-status.md) for the executed checks and [the validation protocol](validation-plan.md) for device and field coverage.

## Findings and regression checks

| Severity | Reproduction | Correction and verification |
| --- | --- | --- |
| P1 | Open the same sheet in two tabs. Approve a count in the first. In the second, inspect the dock and try to export or edit the old row. | The second tab shows the newer revision and hides obsolete sheet totals. Export links are disabled while checking and while stale. A stale edit opens a reload dialog. Chromium checks the banner, disabled export, conflict, fresh revision and exported quantity. |
| P0 | Open an incomplete-session confirmation and edit a count before accepting it. Independent reads across sheets can also observe different moments during parallel updates. | Session export reads all selected sheets in one SQLite snapshot, rechecks after confirmation, and compares membership by ID and order. Direct stale sheet CSV and JSON requests return 409. The store test covers snapshot revisions and ordering. Chromium changes a count during confirmation and verifies no download, then exports the corrected quantity. |
| P1 | Add 20 sheets and attempt to remove one, then save the register from another tab. The earlier register was append-only. | Session-local removal records a tombstone that survives a merged write. The scan and history remain in SQLite and the workspace. Chromium checks both tabs, reload and the retained server record. |
| P1 | Open the camera picker when no native capture is available or return while another sheet is extracting. | The guide provides an upload route and an explicit fallback. Captured files go through quality preview and manual corners. A capture during extraction is staged after the running batch. Chromium simulates input and cancellation, and the JPEG fixture exercises orientation and corners near the size limit. |
| P1 | Import a ruled sheet with 100 inventory rows. The grid originally rejected that number of rules. | The grid accepts 103 horizontal rules including the header and total boundaries. Geometry and Chromium checks verify 100 rows. |
| P2 | Review a session without knowing which sheet revision or how much scan storage it represents. | The command bar shows the sheet revision. The rail shows image bytes for registered sheets. The figures cover original and aligned images and exclude the database and removed sheets. Chromium checks the revision and sheet count. |

## Register, revision and export integrity

The session keeps one ID across reloads and uses sheet IDs for navigation. Two files with identical names remain independent when their digests differ. Identical bytes in a session reuse the existing sheet. Web Locks serialise register writes and same-session identical imports on supporting browsers. Expected revisions, including zero, are checked within the SQLite write transaction. Approval or exclusion and its history entry commit together. The browser also refreshes overview state on focus. Same-origin tabs share the register. Separate profiles and devices do not share that browser register.

| Transition | Required evidence |
| --- | --- |
| Partial → Unreconciled | All rows resolved and no comparison total available. |
| Partial → OCR match | Resolved sum agrees with the recogniser's printed-total reading. Human confirmation is still pending. |
| Partial → Mismatch | All rows resolved and the approved sum differs from the stated total. |
| Partial or Mismatch → Reconciled | All rows resolved and the approved sum equals the human-confirmed total. |
| Reconciled → Partial | A row is reopened. The difference remains pending. |

Printed totals and OCR are retained separately. Neither can supply a row quantity. A mismatch acknowledgement is bound to the sheet revision. Session readiness requires all sheets to be reconciled and repeated SKUs to be resolved. A distinct-count confirmation keeps each source row separate and is invalidated if its evidence changes. Incomplete session CSV requires acknowledgement.

Sheet JSON retains schema version 2, catalogue and model identifiers, unresolved row IDs, exclusions and their reasons. It is available before the first approval. Sheet CSV becomes available after the first approval and uses structured CSV escaping with the SKU held as a string. The session CSV also escapes filenames and protects formula-like names. Spreadsheet import must treat the SKU column as text. Export filenames carry the sheet or session state. The printable report includes displayed counts, model identifiers, unresolved rows, exclusions and a reviewer confirmation line.

## Review and retention

The default queue prioritises exceptions. Row selection and the next-flagged shortcut expose paired crops and the original reading. Blank, zero and unreadable remain textually distinct. The responsive browser regression checks the mobile crop panel and six viewport widths. Physical touch, screen-reader use and native camera permission are outside that automated check.

Removing a sheet changes session membership only. Scans and history can be retained by stopping the server and archiving the complete workspace directory, including its database and images. Use a fresh workspace for new sessions after archiving. Browser session records referring to the archive need that original workspace to reopen their sheets. Retention is manual and disk use can grow during long-running operation.

The validated export boundary is a snapshot of the checked revisions. A later edit can create a newer revision after the snapshot. Field accuracy, physical capture, long-session memory and cross-device collaboration require separate validation.
