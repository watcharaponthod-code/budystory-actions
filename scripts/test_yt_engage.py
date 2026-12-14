from datetime import datetime, timedelta, timezone

import yt_engage

for text in yt_engage.COMMENTS:
    assert (("1)" in text and "2)" in text) or "ทีมบักลิง" in text) and "\n" not in text and len(text) <= 80, text
    assert not any(word in text for word in ("http", "ติดตาม", "บาท", "เกือบ")), text

start = datetime(2026, 12, 14, 3, tzinfo=timezone.utc)
uploads = [(f"v{i}", start + timedelta(minutes=5 * i)) for i in range(10)]
assert len({yt_engage.pick_comment(v, uploads) for v, _ in uploads}) == 10
print("ok")
