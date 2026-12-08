import asyncio
import json
import sys
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_PATH = ROOT / "public" / "data" / "ice-lecture.json"
OUT_DIR = ROOT / "public" / "audio" / "lecture"


def collect_clips(data: dict) -> list[tuple[str, str, Path]]:
    clips: list[tuple[str, str, Path]] = []
    for lec in data.get("lectures", []):
        for beat in lec.get("beats", []):
            clips.append((beat["id"], beat["speech"], OUT_DIR / f"{beat['id']}.mp3"))
    return clips


async def synthesize_all(force: bool = False) -> None:
    data = json.loads(SCRIPTS_PATH.read_text(encoding="utf-8"))
    voice = data.get("voice", "ko-KR-SunHiNeural")
    rate = data.get("edgeRate", "+10%")
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    clips = collect_clips(data)
    sem = asyncio.Semaphore(4)
    generated = 0
    skipped = 0

    async def worker(clip_id: str, speech: str, out_path: Path) -> None:
        nonlocal generated, skipped
        if out_path.exists() and out_path.stat().st_size > 1000 and not force:
            skipped += 1
            return
        async with sem:
            comm = edge_tts.Communicate(text=speech, voice=voice, rate=rate)
            await comm.save(str(out_path))
            generated += 1
            print(f"[audio] generated {out_path.name} ({out_path.stat().st_size} bytes)")

    await asyncio.gather(*(worker(cid, txt, p) for cid, txt, p in clips))
    print(f"[audio] Done: {generated} generated, {skipped} skipped, {len(clips)} total ({voice}, {rate})")


if __name__ == "__main__":
    force_flag = "--force" in sys.argv
    asyncio.run(synthesize_all(force=force_flag))
