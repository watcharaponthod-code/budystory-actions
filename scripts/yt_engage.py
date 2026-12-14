"""yt_engage.py - one two-choice question comment on each new public BudyStory clip.

Scope: top-level comment on our own uploads only. No replies, no other channels,
no channel settings. Goes through the Maton proxy (same route as the uploads).
The YouTube Data API cannot pin comments; pinning is manual in Studio.
"""

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

API = "https://api.maton.ai/youtube/youtube/v3/"
CHANNEL_ID = os.environ.get("YT_CHANNEL_ID", "").strip() or "UCJ5qIG4kQvvMlN8BR98gjeA"
TARGET_VIDEO_ID = os.environ.get("TARGET_VIDEO_ID", "").strip()
MAX_AGE_HOURS = 30
MAX_PER_RUN = 10
BKK = timezone(timedelta(hours=7))

# Fits any clip.
COMMENTS = [
    "ยายด่าแฮงพอบ่? 1) พอแล้ว 2) น้อยไป พิมพ์เลขมาเด้อ",
    "ถ้าเป็นของบ้านเจ้า สิเฮ็ดจั่งได๋? 1) ไล่ตี 2) ถ่ายคลิปลงโลด",
    "คลิปนี้ไผผิด? 1) ยายเผลอ 2) โตแสบ พิมพ์เลขมาเด้อ",
    "รอบหน้าอยากเห็นอีหยังพัง? 1) ตู้เย็น 2) แอร์",
    "ยายควรให้อภัยบ่? 1) ให้ 2) บ่ให้เด็ดขาด",
    "ฮาตอนใด๋สุด? 1) ตอนของพัง 2) ตอนยายด่า",
    "ค่าซ่อมรอบนี้ไผจ่าย? 1) ยาย 2) โตก่อเรื่อง",
    "บ้านเจ้ามีคนแสบจั่งซี้บ่? 1) มี 2) เฮาเอง",
    "ตอนหน้าให้ยายเฮ็ดจั่งได๋? 1) ด่าต่อ 2) เอาคืน",
    "ของแบบนี้พังแล้วสิเฮ็ดจั่งได๋? 1) ซ่อม 2) ซื้อใหม่",
    "รอบหน้าให้พังอยู่ไส? 1) ในครัว 2) หน้าบ้าน",
    "ให้คะแนนความแสบหน่อย 1) แสบธรรมดา 2) แสบคักๆ",
    "ทีมบักลิง 🐒 หรือ ทีมบักด่าง 🐕 ? พิมพ์มาเลย",
]


def api(path, params, body=None):
    headers = {"Authorization": "Bearer " + os.environ["MATON_API_KEY"], "User-Agent": "budystory-engage"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(API + path + "?" + urllib.parse.urlencode(params), data=data, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return json.load(res)
    except urllib.error.HTTPError as error:
        detail = " ".join(error.read(300).decode("utf-8", "ignore").split())
        raise RuntimeError(f"HTTP {error.code} on {path}: {detail}") from None


def parse_time(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def pick_comment(video_id, uploads):
    """Rotate by upload order within the Thai day, so one day never repeats a line.

    uploads: [(video_id, published datetime)] - stable across repeated runs.
    """
    published = dict(uploads)[video_id]
    day = published.astimezone(BKK).date()
    same_day = sorted((at, vid) for vid, at in uploads if at.astimezone(BKK).date() == day)
    position = same_day.index((published, video_id))
    return COMMENTS[(day.toordinal() * 5 + position) % len(COMMENTS)]


def already_commented(video_id):
    data = api("commentThreads", {"part": "snippet", "videoId": video_id, "maxResults": 100, "order": "time"})
    return any(
        item["snippet"]["topLevelComment"]["snippet"].get("authorChannelId", {}).get("value") == CHANNEL_ID
        for item in data.get("items", [])
    )


def main():
    mine = api("channels", {"part": "contentDetails", "mine": "true"}).get("items", [])
    if not mine or mine[0]["id"] != CHANNEL_ID:
        raise SystemExit("Maton connection is not the BudyStory channel; nothing posted")
    playlist = mine[0]["contentDetails"]["relatedPlaylists"]["uploads"]
    items = api("playlistItems", {"part": "contentDetails", "playlistId": playlist, "maxResults": 50}).get("items", [])
    uploads = [
        (i["contentDetails"]["videoId"], parse_time(i["contentDetails"]["videoPublishedAt"]))
        for i in items
        if i["contentDetails"].get("videoPublishedAt")
    ]
    if TARGET_VIDEO_ID:
        targets = [v for v, _ in uploads if v == TARGET_VIDEO_ID]
        if not targets:
            raise SystemExit("TARGET_VIDEO_ID is not among the channel's latest uploads")
    else:
        cutoff = datetime.now(timezone.utc) - timedelta(hours=MAX_AGE_HOURS)
        targets = [v for v, at in uploads if at >= cutoff]

    public = set()
    if targets:
        for video in api("videos", {"part": "status", "id": ",".join(targets)}).get("items", []):
            status = video["status"]
            if status.get("privacyStatus") == "public" and not status.get("madeForKids"):
                public.add(video["id"])

    posted = skipped = failed = 0
    for video_id in targets:
        if posted >= MAX_PER_RUN:
            break
        if video_id not in public:
            skipped += 1
            continue
        try:
            if already_commented(video_id):
                skipped += 1
                continue
            text = pick_comment(video_id, uploads)
            api("commentThreads", {"part": "snippet"}, {
                "snippet": {"videoId": video_id, "topLevelComment": {"snippet": {"textOriginal": text}}}
            })
            posted += 1
            print(f"comment posted: https://www.youtube.com/watch?v={video_id}")
        except RuntimeError as error:
            failed += 1
            print(f"failed on {video_id}: {error}")
    print(f"done: posted={posted} skipped={skipped} failed={failed}")
    if failed and not posted:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
