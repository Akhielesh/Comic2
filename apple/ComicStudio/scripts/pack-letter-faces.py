"""The part of build-letter-faces.mjs that needs fontTools: WOFF2 in, one archive of TrueType files out.

Reads a JSON list of paths under the folder given first, and writes the archive given second. Prints, for each file, its
name there and where its compressed bytes are, so the app reads one without knowing the archive's format.
"""

import io
import json
import os
import sys
import zipfile

from fontTools.ttLib import TTFont, woff2

folder, archive = sys.argv[1:]
files, copyrights = [], []
with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as out:
    for path in json.load(sys.stdin):
        plain = io.BytesIO()
        with open(os.path.join(folder, path), "rb") as source:
            woff2.decompress(source, plain)
        data = plain.getvalue()
        name = os.path.basename(path).removesuffix(".woff2") + ".ttf"
        # A fixed date: the same files always make the same archive.
        entry = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
        entry.compress_type = zipfile.ZIP_DEFLATED
        entry.external_attr = 0o644 << 16
        out.writestr(entry, data)
        info = out.getinfo(name)
        files.append({
            "file": name,
            "at": info.header_offset + 30 + len(info.filename.encode()) + len(info.extra),
            "size": info.compress_size,
            "full": len(data),
        })
        copyrights.append((TTFont(io.BytesIO(data))["name"].getDebugName(0) or "").strip())
json.dump({"files": files, "copyrights": copyrights}, sys.stdout)
