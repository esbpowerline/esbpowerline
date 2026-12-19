"""The watcher must find a PGCB report however late, or oddly numbered, it is.

  python -m unittest scripts/tests/test_watch_pgcb.py
"""

import os
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import watch_sources  # noqa: E402
from daily_extractor import download  # noqa: E402


class WatchPgcb(unittest.TestCase):
    """A fake ERP ({id: energy day}) and an archive whose newest day is 13 Dec, id 5231."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        held = Path(tmp.name) / 'Daily Report 2026-12-13' / 'PGCB'
        held.mkdir(parents=True)
        (held / 'erp_5231.xlsx').write_bytes(b'PK')
        self.served: dict[int, date] = {}
        self.asked: list[int] = []

        def fetch(fid, dest_dir=None):
            self.asked.append(fid)
            return Path(str(fid)) if fid in self.served else None

        for target, name, value in (
            (download, 'DAILY_REPORTS_ROOT', Path(tmp.name)),
            (download, 'download_erp_by_id', fetch),
            (download, 'report_energy_dates', lambda p: (None, self.served[int(p.name)])),
            (download, 'archive_workbook', lambda src, d: src),
            (watch_sources, '_ERP_SEEN', {}),
        ):
            patch = mock.patch.object(target, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def has(self, day):
        return watch_sources._erp_has(date(2026, 12, day), date(2026, 12, day + 1))

    def test_anchor_is_the_newest_collected_id_not_the_august_map(self):
        self.assertEqual(download.known_erp_ids()['2026-12-13'], 5231)
        self.assertEqual(download.known_erp_ids()['2026-08-10'], 5095)

    def test_finds_the_next_day(self):
        self.served[5232] = date(2026, 12, 14)
        self.assertEqual(self.has(14), 'posted on the ERP (id 5232)')

    def test_finds_every_day_of_a_backlog_filed_late(self):
        self.served.update({5232 + i: date(2026, 12, 14 + i) for i in range(5)})
        for d in range(14, 19):
            self.assertTrue(self.has(d), d)

    def test_finds_a_day_filed_after_pgcb_skipped_the_days_before_it(self):
        self.served[5232] = date(2026, 12, 18)
        self.assertEqual(self.has(18), 'posted on the ERP (id 5232)')
        self.assertIsNone(self.has(14))

    def test_a_monthly_report_taking_an_id_does_not_hide_the_day(self):
        self.served[5233] = date(2026, 12, 14)
        self.assertEqual(self.has(14), 'posted on the ERP (id 5233)')

    def test_missing_days_share_their_requests(self):
        for d in range(14, 19):
            self.assertIsNone(self.has(d))
        self.assertEqual(len(self.asked), len(set(self.asked)))
        self.assertLessEqual(len(self.asked), 7)

    def test_a_day_the_watcher_found_anchors_the_next_one(self):
        # Two monthly reports a week apart: each is within reach of the day
        # before it, and out of reach of 13 Dec.
        days = {14: 5232, 15: 5234, 16: 5235, 17: 5237, 18: 5238, 19: 5240}
        for d, fid in days.items():
            self.served[fid] = date(2026, 12, d)
            self.assertEqual(self.has(d), f'posted on the ERP (id {fid})')
            watch_sources._ERP_SEEN.clear()  # the next tick
        self.assertEqual(download.known_erp_ids()['2026-12-19'], 5240)

    def test_window_is_at_least_two_weeks(self):
        self.assertGreaterEqual(watch_sources.LOOKBACK_GRID, 14)


if __name__ == '__main__':
    unittest.main()
