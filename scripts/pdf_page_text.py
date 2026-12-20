"""Print the text layer of a PDF's first page. Used by scripts/ingest-emrd-fuel.ts."""
import sys

import pymupdf

sys.stdout.reconfigure(encoding="utf-8")
with pymupdf.open(sys.argv[1]) as doc:
    sys.stdout.write(doc[0].get_text())
