"""Exercise the complete browser review path against a running local app."""
import argparse
import csv
import json
import re
from io import StringIO
from pathlib import Path
from time import sleep

from playwright.sync_api import expect, sync_playwright


def caption(page, text, seconds, record):
    if not record:
        return
    page.evaluate("""text => {
      let panel = document.getElementById('demo-caption');
      if (!panel) {
        panel = document.createElement('aside');
        panel.id = 'demo-caption';
        panel.style.cssText = 'position:fixed;bottom:18px;left:18px;right:18px;z-index:99;padding:15px 20px;border-radius:9px;background:#15332d;color:#fff;font:600 21px/1.35 system-ui;pointer-events:none';
        document.body.append(panel);
      }
      panel.textContent = text;
    }""", text)
    sleep(seconds)


def check_sheet_switch(page, url):
    previous = page.locator("#download-json").get_attribute("href")
    page.get_by_label("Example condition").select_option("crossed-out")
    page.get_by_role("button", name="Load labelled example").click()
    expect(page.locator("#download-json")).not_to_have_attribute("href", previous)
    target = page.get_by_role("button", name=re.compile(r"Row 4 .*unreadable", re.IGNORECASE))
    expect(target).to_be_visible()
    expect(page.locator("#download-csv")).to_have_attribute("aria-disabled", "true")
    old_json = page.locator("#download-json").get_attribute("href")
    assert old_json
    assert page.request.get(url.rstrip("/") + old_json.replace("/json", "/csv")).status == 409
    assert page.request.get(url.rstrip("/") + old_json).json()["unresolved_rows"]
    page.evaluate("""() => {
      const fetchOriginal = window.fetch;
      window.fetch = async (...args) => {
        const response = await fetchOriginal(...args);
        if (args[0].endsWith('/review')) {
          await new Promise(resolve => {
            window.releaseReview = resolve;
            document.body.dataset.reviewHeld = 'true';
          });
          window.fetch = fetchOriginal;
        }
        return response;
      };
    }""")
    target.click()
    page.get_by_label("Quantity", exact=True).fill("13")
    page.get_by_role("button", name="Approve row").click()
    expect(page.locator("body")).to_have_attribute("data-review-held", "true")
    page.get_by_label("Example condition").select_option("blur")
    page.get_by_role("button", name="Load labelled example").click()
    expect(page.locator("#sheet-heading")).to_have_text("blur.png")
    expect(page.locator("#download-json")).to_have_attribute("href", re.compile(r"/api/sheets/[0-9a-f]{32}/json"))
    expect(page.locator("#download-json")).not_to_have_attribute("href", old_json)
    new_json = page.locator("#download-json").get_attribute("href")
    page.evaluate("""async () => {
      window.releaseReview();
      await new Promise(resolve => setTimeout(resolve, 100));
    }""")
    expect(page.locator("#download-json")).to_have_attribute("href", new_json)
    expect(page.locator("#download-csv")).to_have_attribute("aria-disabled", "true")
    assert page.request.get(url.rstrip("/") + old_json.split("?")[0] + "?revision=1").json()["approved"][0]["sku"] == "0642"
    assert not page.request.get(url.rstrip("/") + new_json).json()["approved"]
    expect(page.locator(".sheet-tab")).to_have_count(2)
    page.get_by_label("Example condition").select_option("blur")
    page.get_by_role("button", name="Load labelled example").click()
    expect(page.locator("#status")).to_contain_text("duplicate of")
    expect(page.locator(".sheet-tab")).to_have_count(2)


def check_header_and_controls(browser, url, root):
    with browser.new_context(viewport={"width": 1440, "height": 900}) as context:
        page = context.new_page()
        page.goto(url)
        name = page.get_by_role("textbox", name="Session name")
        expect(name).to_have_value(re.compile(r"^Stocktake · \d{1,2} \w{3} \d{4}$"))
        name.fill("Stocktake · 3 Dec 2026")
        name.press("Enter")
        second = context.new_page()
        second.goto(url)
        expect(second.locator("#session-name")).to_have_value("Stocktake · 3 Dec 2026")
        name.fill("Discard this edit")
        name.press("Escape")
        expect(name).to_have_value("Stocktake · 3 Dec 2026")
        name.fill("Stocktake · 3 Dec 2026 · Warehouse")
        name.press("Enter")
        expect(second.locator("#session-name")).to_have_value("Stocktake · 3 Dec 2026 · Warehouse")
        page.locator("#new-session").click()
        page.locator("#session-register").select_option(label="Stocktake · 3 Dec 2026 · Warehouse")
        expect(name).to_have_value("Stocktake · 3 Dec 2026 · Warehouse")
        page.reload()
        expect(name).to_have_value("Stocktake · 3 Dec 2026 · Warehouse")

        page.locator("#help-button").click()
        expect(page.locator("#help")).to_be_visible()
        page.locator("#close-help").click()
        expect(page.locator("#help")).to_be_hidden()
        with page.expect_file_chooser() as chooser:
            page.locator("#empty-import").click()
        chooser.value.set_files({"name": "invalid.png", "mimeType": "image/png", "buffer": b"invalid"})
        page.locator("#process").click()
        expect(page.locator("#recovery")).to_be_visible()
        page.locator("#recover-import").click()
        expect(page.locator("#process")).to_be_focused()

        page.locator("#capture").click()
        with page.expect_file_chooser() as chooser:
            page.locator("#capture-upload").click()
        chooser.value.set_files(root / "examples" / "ambiguous.png")
        page.locator("#process").click()
        expect(page.locator("#status")).to_contain_text("Extraction complete")
        page.locator("#next-flagged").click()
        page.locator("#crop-help").click()
        expect(page.locator("#crop-tip")).to_be_visible()
        page.locator("#crop-help").click()
        expect(page.locator("#crop-tip")).to_be_hidden()
        page.locator("#original").click()
        expect(page.locator("#original")).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#original-note")).to_be_visible()
        page.locator("#aligned").click()
        expect(page.locator("#original-note")).to_be_hidden()
        picture = page.get_by_role("img", name="Aligned stocktake sheet")
        page.locator("#actual").click()
        expect(picture).to_have_css("width", re.compile(r"px$"))
        width = picture.evaluate("img => img.getBoundingClientRect().width")
        page.locator("#zoom-in").click()
        assert picture.evaluate("img => img.getBoundingClientRect().width") > width
        page.locator("#zoom-out").click()
        assert abs(picture.evaluate("img => img.getBoundingClientRect().width") - width) <= 1
        page.locator("#fit").click()
        assert picture.evaluate("img => img.getBoundingClientRect().width") <= page.locator("#pan").evaluate("el => el.clientWidth") + 1

        page.locator("#filter").select_option("all")
        page.get_by_role("button", name=re.compile(r"Row 4 ·")).click()
        page.locator("#quantity").fill("13")
        page.locator("#approve").click()
        expect(page.locator("#row-state")).to_have_text("Approved")
        page.locator("#undo").click()
        expect(page.locator("#review-status")).to_have_text("Previous row state restored.")
        page.locator("#export-menu summary").click()
        page.locator("#review-unresolved").click()
        expect(page.locator("#selected")).to_contain_text("Review row 1")


def check_desk_hardening(browser, url, root):
    from time import monotonic
    from PIL import Image, ImageDraw

    clean = root / "examples" / "clean.png"
    with browser.new_context(viewport={"width": 1440, "height": 900}) as context:
        page = context.new_page()
        page.goto(url)
        page.locator("#capture").click()
        expect(page.locator("#capture-guide")).to_contain_text("Include both columns and the total row")
        page.locator("#launch-camera").click()
        expect(page.locator("#capture-status")).to_contain_text("Upload a photo instead")
        assert page.locator("#camera").get_attribute("capture") == "environment"
        page.locator("#camera").set_input_files(clean)
        expect(page.locator("#capture-status")).to_contain_text("Photo ready")
        expect(page.locator("#quality-state")).to_have_text(re.compile("preflight warnings|Check the photo"))
        page.locator("#camera").dispatch_event("cancel")
        expect(page.locator("#capture-status")).to_contain_text("Capture cancelled")
        expect(page.locator("#perspective")).to_be_visible()

        # Same labelled scan, separate file bytes for a capacity test only.
        scan = clean.read_bytes()
        files = [{"name": f"capacity-{i}.png", "mimeType": "image/png",
                  "buffer": scan + bytes([i])} for i in range(19)]
        sheet = Image.new("RGB", (460, 2840), "white")
        draw = ImageDraw.Draw(sheet)
        for i in range(103):
            y = 36 + i * 27
            draw.line((20, y, 440, y), fill="black", width=3)
            if 1 <= i <= 100:
                draw.text((35, y + 5), "0074", fill="black")
                draw.text((240, y + 5), "7", fill="black")
        for x in (20, 200, 440):
            draw.line((x, 36, x, 36 + 102 * 27), fill="black", width=3)
        from io import BytesIO
        encoded = BytesIO()
        sheet.save(encoded, format="PNG")
        files.append({"name": "100-rows.png", "mimeType": "image/png", "buffer": encoded.getvalue()})
        page.locator("#file").set_input_files(files)
        start = monotonic()
        page.locator("#process").click()
        expect(page.locator("#import-progress")).to_contain_text("Reading the sheet")
        page.locator("#camera").set_input_files(clean)
        expect(page.locator("#capture-status")).to_contain_text("Photo queued")
        expect(page.locator(".sheet-tab")).to_have_count(20, timeout=90_000)
        expect(page.locator("#capture-status")).to_contain_text("Photo ready")
        print(f"20-sheet capacity batch: {monotonic() - start:.1f} s (local fixture workload)")
        expect(page.locator("#storage-summary")).to_contain_text("20 sheets")
        page.locator(".sheet-tab").filter(has_text="100-rows.png").click()
        page.locator("#filter").select_option("all")
        expect(page.locator(".row-button")).to_have_count(100)
        image_requests = []
        page.on("request", lambda request: image_requests.append(request.url) if request.url.endswith("/image") else None)
        for index in (0, 1, 2):
            page.locator(".row-button").nth(index).click()
        assert not image_requests
        for width in (390, 480, 800, 1024, 1280, 1440):
            page.set_viewport_size({"width": width, "height": 900})
            assert page.evaluate("document.documentElement.scrollWidth === innerWidth"), width
        page.set_viewport_size({"width": 390, "height": 844})
        page.locator('[data-step="review"]').click()
        page.locator(".row-button").first.click()
        expect(page.locator("#mobile-crops")).to_be_visible()
        assert page.locator("#mobile-crops canvas").count() == 2

        page.set_viewport_size({"width": 1440, "height": 900})
        other = context.new_page()
        other.goto(url)
        expect(other.locator(".sheet-tab")).to_have_count(20)
        sheet_id = page.locator(".sheet-tab").filter(has_text="100-rows.png").get_attribute("data-sheet")
        page.once("dialog", lambda dialog: dialog.accept())
        page.locator("#remove-sheet").click()
        expect(other.locator(".sheet-tab")).to_have_count(19)
        other.locator("#session-name").fill("Retained session")
        other.locator("#session-name").press("Tab")
        page.reload()
        expect(page.locator(".sheet-tab")).to_have_count(19)
        assert page.request.get(url.rstrip("/") + "/api/sheets/" + sheet_id).ok


def check_concurrent_tabs(browser, url, root):
    with browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True) as context:
        first = context.new_page()
        first.goto(url)
        first.locator("#session-name").fill("Concurrent review")
        first.locator("#session-name").press("Tab")
        second = context.new_page()
        second.goto(url)
        expect(second.locator("#session-name")).to_have_value("Concurrent review")

        for page, name in ((first, "ambiguous.png"), (second, "clean.png")):
            page.locator("#file").set_input_files(root / "examples" / name)
            page.locator("#process").click()
        for page in (first, second):
            expect(page.locator("#status")).to_contain_text("Extraction complete", timeout=30000)
        first.reload()
        expect(first.locator(".sheet-tab")).to_have_count(2)
        first.locator(".sheet-tab").filter(has_text="clean.png").click()
        expect(first.locator("#sheet-heading")).to_have_text("clean.png")
        first.locator("#export-menu summary").click()
        with first.expect_download() as capture:
            first.get_by_role("link", name="Export JSON").click()
        fresh = capture.value
        assert fresh.suggested_filename == "stocktake-partial.json"
        assert not json.loads(fresh.path().read_text())["approved"]
        expect(first.locator("#sheet-state")).to_have_text("Exported")

        first.get_by_role("button", name=re.compile(r"Row 1 ·")).click()
        first.locator("#sku").fill("0074")
        first.locator("#quantity").fill("0")
        first.locator("#approve").click()
        expect(first.locator("#row-state")).to_have_text("Approved")
        expect(second.locator("#session-summary")).to_contain_text("1 approved rows")
        expect(second.locator("#session-csv")).to_be_disabled()
        stale_url = first.locator("#download-csv").get_attribute("href")
        assert stale_url and stale_url.endswith("?revision=1")
        first.locator("#export-menu summary").click()
        first.get_by_role("button", name="Export session CSV").click()
        expect(first.locator("#confirmation")).to_be_visible()
        endpoint = url.rstrip("/") + stale_url.split("/csv")[0] + "/review"
        assert second.request.post(endpoint, data={"row": 1, "revision": 1, "action": "reopen"}).ok
        assert second.request.post(endpoint, data={
            "row": 1, "revision": 2, "action": "approve", "sku": "0074", "quantity": "7",
        }).ok
        downloads = []
        first.on("download", lambda item: downloads.append(item))
        first.locator("#confirm-check").check()
        first.locator("#confirm-export").click()
        expect(first.locator("#export-status")).to_contain_text("The session changed while confirming")
        assert not downloads
        expect(first.locator("#revision-notice")).to_contain_text("Reload revision 3")
        expect(first.locator("#stats")).to_be_hidden()
        expect(first.locator("#download-csv")).to_have_attribute("aria-disabled", "true")
        first.locator("#reopen").click()
        expect(first.locator("#review-conflict")).to_be_visible()
        assert first.request.get(url.rstrip("/") + stale_url.split("?")[0]).status == 409
        assert first.request.get(url.rstrip("/") + stale_url).status == 409
        assert first.request.get(url.rstrip("/") + stale_url.replace("/csv", "/json")).status == 409
        first.locator("#reload-revision").click()
        expect(first.locator("#sheet-revision")).to_have_text("Revision 3")
        expect(first.locator("#stats")).to_contain_text("Approved sum 7")
        first.locator("#export-menu summary").click()
        with first.expect_download() as capture:
            first.get_by_role("link", name="Export CSV").click()
        row = next(csv.DictReader(StringIO(capture.value.path().read_text())))
        assert (row["sku"], row["quantity"]) == ("0074", "7")
        first.locator("#export-menu summary").click()
        first.get_by_role("button", name="Export session CSV").click()
        expect(first.locator("#confirmation")).to_be_visible()
        first.locator("#confirm-check").check()
        with first.expect_download() as capture:
            first.locator("#confirm-export").click()
        row = next(csv.DictReader(StringIO(capture.value.path().read_text())))
        assert (row["approved_quantity"], row["sheet_revision"]) == ("7", "3")


def check_session(page, url, root):
    page.goto(url)
    page.get_by_role("button", name="Start new session").click()
    inputs = [root / "examples/ambiguous.png"]
    upload = page.request.get(url.rstrip("/") + "/api/example/blur")
    assert upload.ok
    page.locator("#file").set_input_files([
        {"name": "count-a.png", "mimeType": "image/png", "buffer": inputs[0].read_bytes()},
        {"name": "count-b.png", "mimeType": "image/png", "buffer": upload.body()},
    ])
    page.get_by_role("button", name="Extract counts").click()
    expect(page.locator(".sheet-tab")).to_have_count(2, timeout=30000)
    expect(page.locator("#status")).to_contain_text("Extraction complete")
    expect(page.locator("#session-duplicates")).to_be_visible()
    for name in ("count-a.png", "count-b.png"):
        page.get_by_role("button", name=re.compile(name)).click()
        expect(page.locator("#sheet-heading")).to_have_text(name)
        page.get_by_label("Filter rows").select_option("all")
        page.get_by_role("button", name=re.compile(r"Row 1 ·")).click()
        page.get_by_label("SKU", exact=True).fill("0074")
        page.get_by_label("Quantity", exact=True).fill("0")
        page.get_by_role("button", name="Approve row").click()
        expect(page.locator("#row-state")).to_have_text("Approved")
        page.get_by_role("button", name=re.compile(r"Row 2 ·")).click()
        page.get_by_label("SKU", exact=True).fill("0074")
        expect(page.locator("#field-message")).to_contain_text("Already approved on this sheet")
        expect(page.get_by_role("button", name="Approve row")).to_be_disabled()
        page.locator("#combine-help").click()
        expect(page.locator("#combine-instructions")).to_be_visible()
        page.locator("#inspect-approved").click()
        expect(page.locator("#selected")).to_contain_text("Review row 1")
    page.reload()
    expect(page.locator(".sheet-tab")).to_have_count(2)
    expect(page.locator("#session-summary")).to_contain_text("2 approved rows")
    page.get_by_label("Repeated SKU", exact=True).select_option("0074")
    page.get_by_role("button", name="Review across sheets").click()
    expect(page.get_by_role("button", name="Keep counts separate")).to_be_disabled()
    page.get_by_label("I verified these are distinct counts.").check()
    page.get_by_role("button", name="Keep counts separate").click()
    expect(page.locator("#status")).to_contain_text("Verified separate counts for SKU 0074")
    page.locator("#export-menu summary").click()
    page.get_by_role("button", name="Export session CSV").click()
    expect(page.get_by_role("dialog", name="Confirm export")).to_be_visible()
    page.locator("#confirm-check").check()
    with page.expect_download() as downloaded:
        page.get_by_role("button", name="Confirm", exact=True).click()
    assert downloaded.value.suggested_filename == "stocktake-session-incomplete.csv"
    rows = list(csv.DictReader(StringIO(downloaded.value.path().read_text())))
    assert {row["filename"] for row in rows} == {"count-a.png", "count-b.png"}
    assert {row["sku"] for row in rows} == {"0074"}
    assert len({row["sheet_id"] for row in rows}) == 2
    assert all(row["repeated_across_sheets"] == "true" and row["repeated_sku_confirmed_distinct"] == "true" for row in rows)
    with page.expect_download() as report:
        page.get_by_role("button", name="Export session report").click()
    assert "Reviewer confirmation" in report.value.path().read_text()
    assert "Repeated SKU across sheets" in report.value.path().read_text()
    page.evaluate("() => { window.print = () => { document.body.dataset.printed = 'yes'; }; }")
    page.get_by_role("button", name="Print review record").click()
    expect(page.locator("body")).to_have_attribute("data-printed", "yes")
    page.emulate_media(media="print")
    expect(page.get_by_role("heading", name="Stocktake verification record")).to_be_visible()
    page.emulate_media(media="screen")
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("navigation", name="Mobile workspace").get_by_role("button", name="Inspect").click()
    expect(page.locator("#sheet")).to_be_visible()
    page.get_by_role("navigation", name="Mobile workspace").get_by_role("button", name="Review").click()
    page.get_by_label("Filter rows").select_option("all")
    page.get_by_role("button", name=re.compile(r"Row 1 ·")).click()
    expect(page.locator("#mobile-crops canvas").first).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    page.locator("#close-editor").click()
    expect(page.locator("#mobile-crops")).to_be_hidden()
    page.locator('[data-step="export"]').click()
    expect(page.locator("#export-menu")).to_have_attribute("open", "")


def check_disagreement(page, url):
    page.goto(url)
    page.get_by_role("button", name="Start new session").click()

    def disputed_response(route):
        if route.request.method != "POST":
            route.continue_()
            return
        response = route.fetch()
        payload = response.json()
        row = payload["report"]["rows"][0]
        row["count"].update(raw="12", comparison_raw="17", model_disagreement=True)
        row["flags"].append("Quantity model disagreement")
        route.fulfill(response=response, json=payload)

    page.route("**/api/sheets", disputed_response)
    page.get_by_role("button", name="Load labelled example").click()
    expect(page.locator("#status")).to_contain_text("Extraction complete", timeout=30000)
    page.get_by_label("Filter rows").select_option("disagreement")
    expect(page.locator(".row-button")).to_have_count(1)
    page.locator(".row-button").click()
    expect(page.get_by_label("Quantity", exact=True)).to_have_value("")
    expect(page.locator("#model-comparison")).to_contain_text("Primary 12 · Second 17")
    expect(page.get_by_role("button", name="Approve row")).to_be_disabled()


def run(url, record, check_touching=False):
    root = Path(__file__).resolve().parents[1]
    with sync_playwright() as runner:
        browser = runner.chromium.launch()
        options = {"viewport": {"width": 1440, "height": 900}, "accept_downloads": True}
        if record:
            options.update(record_video_dir=record, record_video_size=options["viewport"], bypass_csp=True)
        context = browser.new_context(**options)
        page = context.new_page()
        page.goto(url)
        expect(page.get_by_role("heading", name="Proof a stocktake sheet")).to_be_visible()
        caption(page, "Upload a ruled stocktake sheet to extract handwritten item IDs and quantities.", 11, record)
        page.locator("#file").set_input_files(root / "examples/ambiguous.png")
        page.get_by_role("button", name="Extract counts").click()
        expect(page.get_by_text("Extraction complete", exact=False)).to_be_visible(timeout=30_000)
        caption(page, "The sheet is aligned and recognised locally. Each row retains its OCR output and source cells.", 11, record)
        page.get_by_label("Filter rows").select_option("attention")
        target = page.get_by_role("button", name="Row 4", exact=False)
        expect(target).to_contain_text(re.compile("unreadable", re.IGNORECASE))
        if record:
            target.scroll_into_view_if_needed()
        target.focus()
        target.press("Enter")
        expect(page.get_by_role("img", name="Quantity source crop")).to_be_visible()
        if record:
            page.locator("#source-cells").scroll_into_view_if_needed()
        if record:
            page.locator("#review").scroll_into_view_if_needed()
        caption(page, "The crossed-out quantity is unreadable. Select the flagged row to inspect both source crops.", 14, record)
        page.get_by_label("Quantity", exact=True).fill("13")
        caption(page, "A reviewer confirms the correct count before approving it. The system retains the original OCR reading.", 12, record)
        page.get_by_role("button", name="Approve row").click()
        expect(page.get_by_text("Row approved.", exact=True)).to_be_visible()
        page.get_by_label("Printed total", exact=True).fill("80")
        page.get_by_role("button", name="Confirm total", exact=True).click()
        expect(page.get_by_text("Confirmed total 80", exact=False)).to_be_visible()
        page.locator("#export-menu summary").click()
        page.get_by_role("link", name="Export CSV").scroll_into_view_if_needed()
        with page.expect_download() as download:
            page.get_by_role("link", name="Export CSV").click()
        rows = list(csv.DictReader(StringIO(download.value.path().read_text())))
        assert download.value.suggested_filename == "stocktake-partial.csv"
        assert len(rows) == 1 and rows[0]["export_status"] == "partial", rows
        assert [rows[0][key] for key in ("row", "sku", "quantity")] == ["4", "0642", "13"], rows
        if not record:
            page.get_by_role("button", name="Row 3", exact=False).click()
            page.get_by_label("Exclusion reason").select_option("Blank")
            page.get_by_label("Review note").fill("Confirmed against source")
            page.get_by_role("button", name="Exclude row").click()
            expect(page.get_by_text("Row excluded.", exact=True)).to_be_visible()
        caption(page, "Export contains the approved count. Unresolved rows remain visible in the workspace and JSON export.", 15, record)
        page.reload()
        expect(page.get_by_text("5 unresolved" if record else "4 unresolved", exact=False)).to_be_visible()
        expect(page.get_by_text("Confirmed total 80", exact=False)).to_be_visible()
        if not record:
            page.get_by_label("Filter rows").select_option("all")
            for number in (1, 2, 5, 6):
                page.get_by_role("button", name=f"Row {number}", exact=False).click()
                page.get_by_label("Exclusion reason").select_option("Other")
                page.get_by_label("Review note").fill("Synthetic mismatch test: deliberately omit this row")
                page.get_by_role("button", name="Exclude row").click()
                expect(page.get_by_text("Row excluded.", exact=True)).to_be_visible()
            expect(page.get_by_text("Export: mismatch", exact=False)).to_be_visible()
            csv_link = page.locator("#download-csv")
            href = csv_link.get_attribute("href")
            assert href
            blocked = page.request.get(url.rstrip("/") + href)
            assert blocked.status == 409
            assert page.request.get(url.rstrip("/") + href + "&confirm_revision=0").status == 409
            page.locator("#export-menu summary").click()
            csv_link.click()
            expect(page.get_by_role("button", name="Confirm", exact=True)).to_be_disabled()
            page.locator("#confirm-check").check()
            with page.expect_download() as confirmed:
                page.get_by_role("button", name="Confirm", exact=True).click()
            assert confirmed.value.suggested_filename == "stocktake-mismatch.csv"
            row = next(csv.DictReader(StringIO(confirmed.value.path().read_text())))
            assert row["export_status"] == "mismatch" and row["total_difference"] == "-67"
            page.get_by_label("Example condition").select_option("heavy-blur")
            page.get_by_role("button", name="Load labelled example").click()
            expect(page.locator("#scan-warnings").get_by_text("Soft edges detected.", exact=False)).to_be_visible(timeout=20_000)
        if not record and not check_touching:
            page.get_by_role("button", name="Start new session").click()
            check_sheet_switch(page, url)
            check_session(context.new_page(), url, root)
            check_disagreement(context.new_page(), url)
            check_concurrent_tabs(browser, url, root)
            check_desk_hardening(browser, url, root)
            check_header_and_controls(browser, url, root)
        if check_touching:
            page.get_by_label("Example condition").select_option("crowded")
            page.get_by_role("button", name="Load labelled example").click()
            expect(page.locator("#sheet-heading")).to_have_text("crowded.png")
            suggestion = page.locator(".row-button").filter(has_text="touching-digit suggestion").first
            expect(suggestion).to_be_visible(timeout=20_000)
            suggestion.click()
            expect(page.locator("#model-comparison")).to_contain_text("Possible SKU")
            expect(page.get_by_label("SKU", exact=True)).to_have_value("")
        video = page.video
        context.close()
        if record and video:
            video.save_as(record / "walkthrough.webm")
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8010")
    parser.add_argument("--record", type=Path)
    parser.add_argument("--check-touching", action="store_true")
    cfg = parser.parse_args()
    run(cfg.url, cfg.record, cfg.check_touching)
