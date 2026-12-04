# SheetProof interview walkthrough

Use a new session and two labelled example files. Rehearse with the same catalogue and checkpoints as the live demo. Prepare two sheets with a SKU that is genuinely counted in two separate locations for the repeated-SKU example. Keep the original images available and use the sheet's labelled values when correcting rows. The [66-second walkthrough](demo/walkthrough.mp4) shows the workflow without requiring a live server.

## Three-minute live demo

| Time | Clicks | Narration |
| --- | --- | --- |
| 0:00–0:20 | Open the desk and leave the source area visible. | A stocktake sheet can contain recognisable digits and still produce a wrong inventory record. A count can come from the wrong row, a blank can be confused with zero, or a repeated SKU can be counted twice. SheetProof links each reading to its source cells and requires approval before export. |
| 0:20–0:50 | Start a new session. Choose both files and select **Extract counts**. Re-select the exact first file and extract again. Point to the rail, exception counts and duplicate upload message. | A stocktake usually arrives as a stack. The session restores after reload, and a content digest catches identical uploads even if the filename changes. |
| 0:50–1:40 | Select the sheet with a known flagged count. Choose **Needs attention**, press **N** or click the row, and point to the two outlines and paired crops. Read the ink, change the quantity and select **Approve row**. Expand history. | The reviewer can inspect the precise SKU and quantity cells and compare them with the aligned page. The corrected count and original recognition remain separate. |
| 1:40–2:10 | Approve the prepared SKU on the second sheet. Open **Review across sheets** and confirm that the two source counts are distinct. Enter and confirm a printed total. Point to the sheet difference and session readiness separately. | Repeated counts stay separate. The sheet compares its approved sum against a confirmed total. The session also checks unresolved sheets and repeated-SKU decisions. |
| 2:10–2:40 | Open **Export**. Choose **Export session CSV**. If incomplete, read the warning, acknowledge it and download. Choose **Print review record** and point to model identifiers, unresolved rows, exclusions and the reviewer line. | The CSV carries approved records and their source and revision. The printable record carries the outstanding exceptions and the reconciliation evidence. |
| 2:40–3:00 | Close print preview and open **Help**. | On 72 clean writer-held-out composite rows, exact row accuracy increased from 52.8% to 86.1% with the optional handwriting model. Accuracy on natural stocktake photos is unverified. Some wrong quantities passed the threshold under skew, so every export still requires human approval. |

## Sixty-second screen-share

| Time | Action and narration |
| --- | --- |
| 0:00–0:10 | Show the prepared two-sheet session. “The desk makes handwritten inventory counts traceable to their source cells.” |
| 0:10–0:27 | Select a flagged row, show both crops, correct a count and approve. “The new value and the original reading are both available for audit.” |
| 0:27–0:40 | Open the repeated-SKU dialog. “Separate physical counts stay separate, and a reviewer records that decision.” |
| 0:40–0:52 | Show the reconciliation dock and open session CSV. “The filename and records carry the export state. An incomplete session needs acknowledgement.” |
| 0:52–1:00 | Open Help. “The model reached 86.1% exact row accuracy on clean composites. Natural stocktake photo accuracy remains unverified.” |

## Interview Q&A

- **Why keep human approval?** Screening and approval solve different problems. In the skew stress case, two wrong quantities passed the screening threshold. A reviewer still checks the source and accepts responsibility for the exported value.
- **Why keep the original reading?** It supports error diagnosis and lets another reviewer distinguish an extraction error from a correction. The crop gives both readings a common source.
- **Why one approved row per SKU?** A repeat within a single sheet is a potential double count. A reviewer verifies the source and decides which approved record to keep. Across sheets, a distinct-count confirmation preserves separate source records.
- **Why separate reconciliation?** A sheet may match its printed total while the session still has an unfinished sheet or an unresolved repeated SKU. The two states answer different questions.
- **What happens with two tabs?** The server checks an expected revision when applying an edit. The browser signals a newer revision, blocks stale export and lets the reviewer reopen the latest sheet. The register is local to the same browser profile.
- **What does 86.1% mean?** Both the SKU and quantity matched on 62 of 72 clean writer-held-out composite rows. It measures the recognition task under those conditions. Natural-photo performance remains open.
- **What would you validate next?** Use de-identified real photos with two independent annotations per row. Hold out entire sheets and compare wrong unflagged quantities, review workload and export correctness.
- **What would change before production?** Prove the capture and review workflow in a controlled pilot first. Shared access would need authenticated users, reviewer identity, server-side session storage, retention rules and a transaction-backed export.
