# SheetProof final hardening status

| Area | Status | Evidence | Remaining risk |
| --- | --- | --- | --- |
| Phone capture | Browser paths verified. Physical iPhone and Android untested. | Chromium exercised the framing guide, unavailable-camera fallback, a simulated capture and cancellation, and capture queued during import. A 9.99 MB JPEG fixture exercised EXIF orientation and perspective correction. | OS permissions, native picker behaviour, actual rear camera selection and in-hand operation. |
| Natural photos | Accuracy unverified | Quality checks are advisory. The published 86.1% exact row result covers 72 clean writer-held-out composite rows. No labelled natural-photo set was evaluated here. | Accuracy and workload in real stocktake conditions. |
| Cross-tab and capacity | Tested in one Chromium profile | Two-tab imports, stale revision block and reload, membership removal retained across tabs, 20 sheets and a 100-row sheet. The local 20-sheet fixture batch took about 1.3 seconds in the passing smoke run. Three row switches issued no additional aligned-image requests. | Sustained 60-minute operation and hardware variability. Networked multi-device use is outside the loopback build. |
| Reconciliation and export | Audited | SQLite revision checks and session snapshots, confirmed-total transitions, leading-zero CSV, JSON before approval, stale/mismatch controls, printable review and session export. | Natural-photo references and human reconciliation in field conditions. |
| Interface | Browser-verified | No horizontal overflow at 390, 480, 800, 1024, 1280 and 1440 px. Paired crops visible in mobile review. | Physical touch, screen-reader and device text scaling. |
| Demo | Scripts and recorded reference available | [Demo script and interview Q&A](demo-script.md) and [66-second walkthrough](demo/walkthrough.mp4). | Live delivery depends on the presenter and local examples. |

## Changed files

- `inventory/grid.py`, `inventory/image_quality.py` and `inventory/webserver.py` cover long sheets, advisory capture checks and scan-size reporting.
- `inventory/store.py` and `inventory/webserver.py` supply a transactional session export snapshot.
- `inventory/web/app.js`, `inventory/web/index.html` and `inventory/web/style.css` cover capture, revision feedback, export guards, storage and removal.
- `tests/browser_smoke.py`, `tests/test_geometry.py`, `tests/test_review.py` and `tests/test_store.py` cover the changed workflows.
- [Audit](session-reconciliation-audit.md), [validation plan](validation-plan.md), [demo script](demo-script.md) and this status record document the work.

## Checks run

- `python -m unittest discover -s tests` — 25 tests passed.
- `python tests/browser_smoke.py --url <isolated-loopback-server>` — passed with the bundled baseline.
- `node --check inventory/web/app.js` and `git diff --check` — passed.
