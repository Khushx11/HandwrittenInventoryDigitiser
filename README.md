# SheetProof

**Source-linked review for handwritten stocktakes.**

Turn a stack of photographed stocktake sheets into reviewed inventory records. Check each SKU and count against its source crop, resolve repeated counts, reconcile printed totals and export only approved records.

Project by Khush Bhavin Maru · Adelaide University (Australia) MAAIM.

Formerly Handwritten Inventory Sheet Digitiser.

![Python 3.11–3.13](https://img.shields.io/badge/Python-3.11%E2%80%933.13-4F5B3A) ![Local first](https://img.shields.io/badge/storage-local--first-66705C) ![Multi-sheet sessions](https://img.shields.io/badge/sessions-multi--sheet-4F5B3A) ![Human approval required](https://img.shields.io/badge/export-human%20approval%20required-9A4A3A)

[Open the desk](http://127.0.0.1:8013) · [66-second walkthrough](#demo) · [Evaluation](#evaluation) · [Run locally](#run-locally)

**86.1% exact row accuracy** with the optional handwriting model on **72 clean writer-held-out composite rows**. Accuracy on naturally photographed stocktake sheets remains unverified. Run `inventory-digitiser-setup` after [installation](#run-locally).

<img src="docs/demo/preview.png" width="920" alt="SheetProof stocktake session verification desk showing a source sheet, paired SKU and quantity crops, exception queue and row editor.">

*Every recognised value stays linked to the cell it came from.*

## At a glance

| Item | Detail |
| --- | --- |
| Workspace | Local stocktake session verification desk |
| Input | PNG, JPEG or WebP up to 10 MB per image |
| Sheet format | Two ruled columns, a header and a final total row. The total may be blank. |
| Session support | Multiple sheets with recovery after reload in the same browser. Current browsers serialise session updates across tabs and refresh the session summary after reviews in another tab. |
| Review | Exception-first. Every exported count requires explicit human approval. |
| Output | Sheet CSV or JSON, session CSV and a printable review record |
| Storage | SQLite review history and local scan files. Session register stored in the browser. |
| Server | Loopback only. Conservative desk on port 8013 and offline baseline on port 8010. |
| Verification | 21 Python tests and a Chromium workflow |

## What the desk does

| Capability | What the reviewer sees | What it protects |
| --- | --- | --- |
| Session register | Multiple sheets, status and exception counts | Keeps the batch and progress visible after a reload |
| Source-linked review | Aligned page, selected row and paired SKU and quantity crops | Gives the reviewer the handwriting behind each proposed count |
| Exception queue | Flagged, disputed, unknown, repeated or unreadable entries | Brings rows that need attention to the front |
| Row verification | Original OCR, approved value and approval history | Preserves the original reading and the reviewer’s decision |
| Reconciliation | Sheet totals and a separate session summary | Surfaces mismatches and unresolved sheets before export |
| Printable review record | Unresolved rows, exclusions, totals and model identifiers | Documents what was reviewed and what remains open |

A blank cell, a zero count and an unreadable mark remain separate states.

## Demo

[Watch the 66-second captioned walkthrough](https://raw.githubusercontent.com/Khushx11/HandwrittenInventoryDigitiser/main/docs/demo/walkthrough.mp4). Load two sheets, inspect a flagged row, correct a count, confirm a repeated SKU represents distinct stock and export the approved session records.

<table>
<tr>
<td><img src="docs/demo/session-rail.png" width="260" alt="Session rail listing two imported sheets with flagged row counts and review status."></td>
<td><img src="docs/demo/review-crops.png" width="580" alt="Paired source crops showing handwritten SKU 0642 and its crossed-out quantity."></td>
</tr>
<tr><td><em>Two sheets in one stocktake session.</em></td><td><em>Paired cells from the selected row.</em></td></tr>
</table>

<img src="docs/demo/reconciliation.png" width="900" alt="Reconciliation dock showing the approved sum, confirmed printed total, unresolved rows and incomplete session state.">

*Sheet reconciliation and session readiness are shown separately.*

- Selecting a row outlines the two cells on the aligned page and places both crops above it.
- When the models disagree, the editor displays both readings and leaves the disputed field empty.
- The mobile editor keeps the crops above the fields. Export filenames carry the sheet or session state.

## Run locally

Use Python 3.11–3.13.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install .
inventory-digitiser-setup
```

Open <http://127.0.0.1:8013>. The first setup downloads checksum-verified MNIST and PenDigits archives and trains both checkpoints locally. Subsequent launches reuse verified weights. The degradation-trained model supplies the primary reading and the standard MLP provides the second reading.

| Command | Purpose | Port |
| --- | --- | --- |
| `inventory-digitiser-setup` | Train or verify both checkpoints and open the conservative review desk | 8013 |
| `inventory-digitiser` | Open the offline preview with the bundled baseline | 8010 |

## How a sheet becomes a reviewed record

```mermaid
flowchart TD
  A["Sheet upload"] --> B["Format and size check"]
  B --> C["Orientation and four-corner perspective correction"]
  C --> D["Deskew and detect the ruled grid"]
  D --> E["Extract rows and cells"]
  E --> F["Recognise digits locally"]
  F --> G["Validate against the catalogue"]
  G --> H["Review exceptions and approve counts"]
  H --> I["Reconcile the sheet"]
  I --> J["Reconcile the session"]
  J --> K["Export records or print the review report"]
```

The reviewer can trace each reading through **the original scan, the aligned page, the row location and the individual SKU and quantity crops**. Bounded decoding and grid detection establish the reading area. Catalogue matching suggests candidates within one edit. The optional second model surfaces disagreements, and edits preserve the original OCR. [Extraction pipeline](inventory/pipeline.py) · [Difficult-scan handling](docs/difficult-scans.md)

## Multi-sheet and duplicate handling

| Situation | Desk behaviour |
| --- | --- |
| Identical file uploaded twice | Detects the matching file digest and keeps one sheet in the session |
| A new photo shows the same page | The digest may differ. The reviewer checks matching counts and sources. |
| A SKU repeats on one sheet | Flags the candidate and enforces one approved row per SKU |
| A SKU appears across sheets | Shows both sources and flags the repeated SKU at session level |
| Repeated counts represent distinct stock | Records the reviewer’s confirmation and exports the source records separately |

## Evaluation

### Exact row accuracy on clean composites

<img src="docs/figures/row-accuracy.png" width="850" alt="Bar chart comparing exact row accuracy for the original recogniser and the optional handwriting model.">

*Exact row accuracy on the same 72 clean composites, made from held-out writers and layouts. A row matches when both the SKU and quantity match.* [Baseline measurements](docs/writer-metrics.json) · [Optional model measurements](docs/additional-model-writer-metrics.json)

### Official digit tests

<img src="docs/figures/digit-accuracy.png" width="850" alt="Grouped bar chart comparing MNIST and PenDigits accuracy for the standard and degradation-trained MLPs.">

*Accuracy on 10,000 official MNIST test digits and 3,498 official PenDigits test digits. These splits measure isolated digit recognition.* [Standard model](docs/additional-handwriting-metrics.json) · [Degradation-trained model](docs/robust-digit-metrics.json)

### Blur and severe blur

<img src="docs/figures/blur-results.png" width="850" alt="Paired bar chart showing exact row accuracy under blur and severe blur for the standard and degradation-trained models.">

*Exact row accuracy under paired blur tests, with the same 72 composite rows per condition.* [Standard model stress results](docs/stress-standard-model.json) · [Degradation-trained stress results](docs/stress-augmented-model.json)

### Review workload and residual errors

<img src="docs/figures/review-threshold.png" width="920" alt="Chart showing rows sent for review and rows left unflagged for clean, skewed and two-model stress conditions, with wrong quantities among the unflagged rows.">

*Simulated screening. At 0.80, 12 of 72 clean rows were unflagged and all 12 were correct. Two wrong quantities passed under skew. At 0.99, the stricter two-model policy flagged 630 of 648 stress observations and left 18 unflagged, with no observed wrong quantities among those 18.* [Baseline protocol](docs/evaluation.md) · [Two-model screening](docs/difficult-scans.md#conservative-review-mode)

Higher review rates can reduce residual error at the cost of more manual work. The screening scores are uncalibrated, and every exported count still requires explicit approval.

### Benchmark summary

| Measurement and test condition | Result |
| --- | ---: |
| Original recogniser, exact rows on 72 clean composites | 52.8% |
| Optional handwriting model, exact rows on the same clean composites | 86.1% |
| Original recogniser, exact quantities on the same clean composites | 83.3% |
| Optional handwriting model, exact quantities on the same clean composites | 94.4% |
| Standard MLP, official MNIST digit test | 97.46% |
| Standard MLP, official PenDigits digit test | 93.40% |
| Degradation-trained MLP, official MNIST digit test | 97.51% |
| Degradation-trained MLP, official PenDigits digit test | 94.63% |
| Correct touching-SKU proposals on crowded composites | 38 of 42 |
| Original recogniser, rows unflagged at 0.80 on clean composites | 12 of 72 |
| Errors among those 12 clean rows | 0 |

| Condition · 72 held-out composite rows each | Standard MLP | Degradation-trained MLP |
| --- | ---: | ---: |
| Clean | 86.1% | 88.9% |
| Blur | 75.0% | 86.1% |
| Severe blur | 47.2% | 55.6% |
| Crowded digits before suggestions | 25.0% | 25.0% |

The stress table compares **two MLPs**. The 52.8% result in the summary comes from the original recogniser. The touching-digit count measures review suggestions, with four incorrect proposals among the 42. [Stress protocol](docs/difficult-scans.md) · [Touching digits](docs/touching-digits-and-real-photos.md) · [Separate procedural-ink evaluation](docs/evaluation.md)

## Verified and open

| Verified | Still open |
| --- | --- |
| Batch import, session recovery and identical-file detection | Physical phone capture |
| Repeated SKU review and explicit confirmation of distinct counts | Long sessions and operational use across devices |
| Sheet and session reconciliation, CSV export and print | Natural stocktake photographs across lighting and paper types |
| Writer-held-out composites and official isolated-digit tests | False-accept rate on a large labelled set of full stocktake photos |
| 21 Python tests, Chromium workflow and six viewport-width checks | Broader stocktake layouts and field conditions |

The sheet benchmark composites stylus strokes onto generated tables. The measurements inform review design. Accuracy on naturally photographed stocktake sheets remains unverified.

## Reconciliation and export

| Sheet state | Meaning | Filename example |
| --- | --- | --- |
| Partial | Some rows are unresolved | `stocktake-partial.csv` |
| Unreconciled | All rows are resolved and the comparison total is unavailable | `stocktake-unreconciled.csv` |
| OCR match | Approved sum agrees with the OCR total, which still needs a human check | `stocktake-ocr-match.csv` |
| Mismatch | Approved sum differs from the stated total | `stocktake-mismatch.csv` |
| Reconciled | Approved sum matches the reviewer-confirmed total | `stocktake-reconciled.csv` |

| Session state | Meaning | Filename example |
| --- | --- | --- |
| Incomplete | At least one sheet is unreconciled, unavailable or unresolved, or repeated counts still need review | `stocktake-session-incomplete.csv` |
| Ready to export | Every sheet matches a reviewer-confirmed total and repeated counts are resolved | `stocktake-session-reconciled.csv` |
| Exported | Download confirmation for the file just produced. The file keeps its reconciliation state. | State remains in the filename |

Sheet downloads are bound to the revision displayed in the desk. If another tab saved a change, reopen the sheet to review that revision before exporting. A mismatch requires explicit confirmation for that revision. An incomplete session CSV requires acknowledgement and contains approved records only. If any sheet changes while that confirmation is open, review the updated session and retry the export. CSV becomes available after the first approval. Use JSON for a sheet with no approved rows. SKU values retain leading zeros on disk. Select **text** for the SKU column when importing into a spreadsheet. The printed total never fills a missing quantity.

<img src="docs/demo/print-record.png" width="820" alt="Printable verification record showing sheet totals, approved rows, model identifiers and unresolved row IDs for a multi-sheet session.">

*The printable record retains exceptions and evidence even for sheets without approved counts.*

## Repository map

| Path | Contents |
| --- | --- |
| [`inventory/`](inventory/) | Geometry, grid detection, digit recognition, review and export |
| [`inventory/web/`](inventory/web/) | Local browser interface and offline fonts |
| [`docs/`](docs/) | Evaluation, data provenance and demo assets |
| [`tests/`](tests/) | Python and Chromium checks |
| `runtime/` | Default location for local scan files and review history |

## Reproduce the evaluation

Run from the repository root after installing the package.

```bash
python -m inventory.evaluate --output /tmp/sheetproof-procedural.json

curl --fail --location 'https://archive.ics.uci.edu/static/public/160/uji+pen+characters.zip' -o /tmp/uji-pen.zip
python -m inventory.writer_benchmark /tmp/uji-pen.zip --output /tmp/sheetproof-writer-metrics.json

python -m unittest discover -s tests -v
```

The Python suite and [Chromium workflow](tests/browser_smoke.py) cover batch import, reload, duplicate resolution, unreadable and disputed fields, mismatch confirmation, leading-zero CSV exports, the print record, revision-zero JSON and concurrent-tab session recovery and export checks. See [evaluation details](docs/evaluation.md) and [additional model reproduction](docs/additional-handwriting.md).

## Credits

Project by **Khush Bhavin Maru · Adelaide University (Australia) MAAIM**.

Handwriting data comes from **MNIST** by Yann LeCun, Corinna Cortes and collaborators, **PenDigits** by Fevzi Alimoglu and Ethem Alpaydin, and **UJI Pen Characters** by D. Llorens, F. Prat, A. Marzal and J. M. Vilar. [Dataset provenance and licences](docs/data.md)

Scans and review history remain local by default. The app binds to loopback.
