from contextlib import contextmanager
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from .review import approve, confirm_total, exclude


class Store:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.db = self.directory / "stocktake.sqlite3"
        with self.connect() as connection:
            connection.execute("CREATE TABLE IF NOT EXISTS sheets (id TEXT PRIMARY KEY, report TEXT NOT NULL)")
            connection.execute("""CREATE TABLE IF NOT EXISTS history
                               (sequence INTEGER PRIMARY KEY, sheet TEXT, event TEXT NOT NULL)""")

    @contextmanager
    def connect(self):
        connection = sqlite3.connect(self.db, timeout=10)
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def add(self, image, report, *, original=None):
        sheet = uuid4().hex
        target = self.directory / (sheet + ".png")
        source = self.directory / (sheet + "-original.png")
        try:
            image.save(target)
            if original is not None:
                original.save(source)
            with self.connect() as connection:
                connection.execute("INSERT INTO sheets VALUES (?, ?)", (sheet, json.dumps(report)))
        except Exception:
            target.unlink(missing_ok=True)
            source.unlink(missing_ok=True)
            raise
        return sheet

    @staticmethod
    def read(connection, sheet):
        result = connection.execute("SELECT report FROM sheets WHERE id = ?", (sheet,)).fetchone()
        if result is None:
            raise KeyError("Sheet not found.")
        return json.loads(result[0])

    @staticmethod
    def history(connection, sheet):
        return [json.loads(event) for (event,) in connection.execute(
            "SELECT event FROM history WHERE sheet = ? ORDER BY sequence", (sheet,))]

    def get(self, sheet):
        with self.connect() as connection:
            connection.execute("BEGIN")
            report = self.read(connection, sheet)
            report["history"] = self.history(connection, sheet)
            return report

    def snapshot(self, sheets):
        """Read the requested sheets and histories from one SQLite snapshot."""
        with self.connect() as connection:
            connection.execute("BEGIN")
            reports = []
            for sheet in sheets:
                try:
                    report = self.read(connection, sheet)
                except KeyError:
                    reports.append(None)
                    continue
                report["history"] = self.history(connection, sheet)
                reports.append(report)
            return reports

    def update(self, sheet, row_id, sku, quantity, revision, action, reason=None):
        with self.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            report = self.read(connection, sheet)
            if revision != report.get("revision", 0):
                raise ValueError("This sheet changed. Reload before making another edit.")
            if action == "confirm-total":
                before = report.get("verified_total")
                confirm_total(report, quantity)
                after = report["verified_total"]
            else:
                row = next((row for row in report["rows"] if row["id"] == row_id), None)
                if row is None:
                    raise KeyError("Row not found.")
                before = row["verified"] or ({"exclusion_reason": row["exclusion_reason"]} if row.get("exclusion_reason") else None)
                if action == "reopen":
                    row["verified"] = None
                    row.pop("exclusion_reason", None)
                elif action == "approve":
                    approve(report, row, sku, quantity)
                elif action == "exclude":
                    exclude(row, reason)
                else:
                    raise ValueError("Unknown review action.")
                after = row["verified"] or ({"exclusion_reason": row["exclusion_reason"]} if row.get("exclusion_reason") else None)
            report["revision"] = revision + 1
            event = {"row": row_id, "action": action, "before": before, "after": after,
                     "time": datetime.now(timezone.utc).isoformat()}
            connection.execute("UPDATE sheets SET report = ? WHERE id = ?", (json.dumps(report), sheet))
            connection.execute("INSERT INTO history (sheet, event) VALUES (?, ?)", (sheet, json.dumps(event)))
            report["history"] = self.history(connection, sheet)
            return report
