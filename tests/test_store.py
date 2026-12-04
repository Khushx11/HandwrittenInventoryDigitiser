import tempfile
import unittest

from PIL import Image

from inventory.store import Store
from test_review import report


class StoreTests(unittest.TestCase):
    def test_approval_history_survives_reopening_and_stale_edit_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            store = Store(folder)
            sheet = store.add(Image.new("RGB", (100, 100)), report())
            store.update(sheet, 1, "0012", "0", 0, "approve")
            with self.assertRaisesRegex(ValueError, "Reload"):
                store.update(sheet, 1, "0012", "20", 0, "approve")
            final = Store(folder).update(sheet, 1, None, None, 1, "reopen")
            self.assertIsNone(final["rows"][0]["verified"])
            self.assertEqual(final["rows"][0]["count"]["raw"], "0")
            self.assertEqual([event["action"] for event in final["history"]], ["approve", "reopen"])

    def test_confirmed_total_is_audited_without_overwriting_ocr(self):
        with tempfile.TemporaryDirectory() as folder:
            store = Store(folder)
            sheet = store.add(Image.new("RGB", (100, 100)), report())
            updated = store.update(sheet, None, None, "14", 0, "confirm-total")
            self.assertEqual(updated["verified_total"], 14)
            self.assertEqual(updated["total"]["raw"], "0")
            self.assertEqual(updated["history"][0]["after"], 14)

    def test_report_and_history_use_one_read_snapshot(self):
        with tempfile.TemporaryDirectory() as folder:
            reader, writer = Store(folder), Store(folder)
            sheet = reader.add(Image.new("RGB", (100, 100)), report())
            with reader.connect() as connection:
                connection.execute("PRAGMA journal_mode = WAL")
            read = reader.read

            def read_before_concurrent_approval(connection, sheet_id):
                snapshot = read(connection, sheet_id)
                writer.update(sheet, 1, "0012", "7", 0, "approve")
                return snapshot

            reader.read = read_before_concurrent_approval
            before = reader.get(sheet)
            self.assertIsNone(before["rows"][0]["verified"])
            self.assertEqual(before["history"], [])
            after = writer.get(sheet)
            self.assertEqual(after["revision"], 1)
            self.assertEqual(after["rows"][0]["verified"]["quantity"], 7)
            self.assertEqual(after["history"][0]["after"]["quantity"], 7)

    def test_session_snapshot_keeps_requested_sheet_order_and_revisions(self):
        with tempfile.TemporaryDirectory() as directory:
            store = Store(directory)
            first = store.add(Image.new("RGB", (32, 32)), report())
            second = store.add(Image.new("RGB", (32, 32)), report())
            store.update(first, 1, "0012", "7", 0, "approve")
            current, missing, older = store.snapshot([first, "0" * 32, second])
            self.assertEqual(current["revision"], 1)
            self.assertEqual(current["history"][0]["action"], "approve")
            self.assertIsNone(missing)
            self.assertEqual(older.get("revision", 0), 0)
