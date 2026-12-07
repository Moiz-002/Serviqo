import argparse
import asyncio
from fractions import Fraction
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import wave

import edge_tts


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "output"
AUDIO = OUTPUT / "audio"
CUES = AUDIO / "cues"
BUILD = ROOT / ".runtime" / "edit"
SUBTITLES = OUTPUT / "subtitles"
SCENES = json.loads((ROOT / "scenes.json").read_text(encoding="utf-8"))
FPS = 30
RATE = 48_000


def executable(name):
    found = shutil.which(name)
    if found:
        return found
    winget = Path(os.environ["LOCALAPPDATA"]) / "Microsoft" / "WinGet" / "Links" / f"{name}.exe"
    if winget.exists():
        return str(winget)
    raise SystemExit(f"Install FFmpeg with winget and make {name} available on PATH.")


def ffmpeg(*args, capture=False):
    return subprocess.run(
        [executable("ffmpeg"), "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
         "-filter_threads", "2", *map(str, args)],
        cwd=BUILD, check=True, capture_output=capture,
    )


def probe(file):
    output = subprocess.check_output([
        executable("ffprobe"), "-v", "error", "-show_streams", "-show_format", "-of", "json", str(file),
    ])
    return json.loads(output)


def dump(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def wave_duration(file):
    with wave.open(str(file), "rb") as audio:
        return audio.getnframes() / audio.getframerate()


def cue_file(scene, index, extension):
    return CUES / f"{scene}-{index + 1:02}.{extension}"


async def synthesize(scene, index, text, voice, limiter):
    mp3 = cue_file(scene, index, "mp3")
    words = []
    async with limiter:
        for attempt in range(3):
            try:
                words.clear()
                communication = edge_tts.Communicate(text, voice, rate="-2%", boundary="WordBoundary")
                with mp3.open("wb") as destination:
                    async for event in communication.stream():
                        if event["type"] == "audio":
                            destination.write(event["data"])
                        elif event["type"] == "WordBoundary":
                            words.append({key: event[key] for key in ("offset", "duration", "text")})
                if words and mp3.stat().st_size:
                    break
                raise RuntimeError("Edge TTS returned no speech or word timings.")
            except Exception:
                if attempt == 2:
                    raise
                await asyncio.sleep(1 + attempt)
    wav = cue_file(scene, index, "wav")
    ffmpeg("-i", mp3, "-ar", RATE, "-ac", 1, "-c:a", "pcm_s16le", wav)
    dump(cue_file(scene, index, "json"), words)
    return wave_duration(wav)


def combine_clips(scene, cues, duration, output):
    with wave.open(str(output), "wb") as destination:
        destination.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        for index, start in cues:
            delay = round(start * RATE) - destination.tell()
            if delay < 0:
                raise ValueError(f"Overlapping speech in {scene}, cue {index + 1}.")
            destination.writeframes(b"\0\0" * delay)
            with wave.open(str(cue_file(scene, index, "wav")), "rb") as source:
                destination.writeframes(source.readframes(source.getnframes()))
        tail = round(duration * RATE) - destination.tell()
        if tail < 0:
            raise ValueError(f"Speech exceeds the available duration for {scene}.")
        destination.writeframes(b"\0\0" * tail)


async def narrate(voice):
    CUES.mkdir(parents=True, exist_ok=True)
    BUILD.mkdir(parents=True, exist_ok=True)
    limiter = asyncio.Semaphore(3)
    flat = [(scene["id"], i, text) for scene in SCENES for i, text in enumerate(scene["cues"])]
    durations = await asyncio.gather(*(synthesize(*item, voice, limiter) for item in flat))
    timings = {scene["id"]: [] for scene in SCENES}
    for (scene, _, _), duration in zip(flat, durations, strict=True):
        timings[scene].append(duration)
    for scene, clips in timings.items():
        time = 0.33
        cues = []
        for i, duration in enumerate(clips):
            cues.append((i, time))
            time += duration + 0.62
        combine_clips(scene, cues, time, AUDIO / f"{scene}.wav")
    dump(AUDIO / "timings.json", timings)
    dump(AUDIO / "voice.json", {"engine": "Edge TTS", "voice": voice, "rate": "-2%"})
    print(f"Generated {len(timings)} scene clips and {len(durations)} timed narration cues.")


def aligned_captions(scene, index):
    """Use speech marks to time text from the authored script, including punctuation."""
    text = scene["cues"][index]
    words = json.loads(cue_file(scene["id"], index, "json").read_text(encoding="utf-8"))
    chunks = []
    position = 0
    for word in words:
        match = re.search(re.escape(word["text"]), text[position:], re.IGNORECASE)
        if match is None:
            raise ValueError(f"Could not align speech marks to {scene['id']} cue {index + 1}.")
        first = position + match.start()
        if chunks:
            chunks[-1]["end_text"] = first
        chunks.append({
            "start_text": 0 if not chunks else first,
            "end_text": len(text),
            "start": word["offset"] / 10_000_000,
            "end": (word["offset"] + word["duration"]) / 10_000_000,
        })
        position += match.end()
    captions = []
    start = 0
    for index, word in enumerate(chunks):
        line = text[chunks[start]["start_text"]:word["end_text"]].strip()
        at_end = index == len(chunks) - 1
        next_long = not at_end and chunks[index + 1]["end_text"] - chunks[start]["start_text"] > 56
        mid_status = re.search(r"\bHTTP(?: four(?: oh)?)?$", line)
        if at_end or (next_long and not mid_status) or (len(line) >= 29 and line[-1] in ".?!"):
            captions.append((chunks[start]["start"], word["end"] + 0.10, line))
            start = index + 1
    for index, (first, last, text) in enumerate(captions):
        if index + 1 < len(captions):
            last = min(last, captions[index + 1][0])
        yield first, last, text


def srt_time(seconds):
    hours, ms = divmod(round(seconds * 1000), 3_600_000)
    minutes, ms = divmod(ms, 60_000)
    seconds, ms = divmod(ms, 1000)
    return f"{hours:02}:{minutes:02}:{seconds:02},{ms:03}"


def ass_time(seconds):
    return srt_time(seconds)[1:-1].replace(",", ".")


def write_srt(filename, captions):
    filename.write_text("\n".join(
        f"{i}\n{srt_time(start)} --> {srt_time(end)}\n{text}\n"
        for i, (start, end, text) in enumerate(captions, 1)
    ), encoding="utf-8")


def write_ass(filename, captions, scene=None, duration=0, status=None, verdict=0):
    header = """[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Captions,Arial,36,&H00FFFFFF,&H00FFFFFF,&H002A3708,&H002A3708,-1,0,0,0,100,100,0,0,3,10,0,2,90,90,18,1
Style: Title,Arial,26,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,7,120,120,17,1
Style: Result,Arial,26,&H009AE3B5,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,9,120,120,17,1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
"""
    events = []

    def event(start, end, style, text):
        events.append(f"Dialogue: 0,{ass_time(start)},{ass_time(end)},{style},,0,0,0,,{text}")

    for start, end, text in captions:
        event(start, end, "Captions", text)
    if scene and status:
        event(0, duration, "Title", f"{scene['id']}   /   {scene['title']}")
        event(0, verdict, "Result", r"{\c&HFFFFFF&}PLAYWRIGHT")
        colour = r"{\c&HBBBBFF&}" if status == "FAIL" else ""
        event(verdict, duration, "Result", colour + f"{status}   ·   {scene['evidence']}")
    filename.write_text(header + "\n".join(events) + "\n", encoding="utf-8")


def results(label):
    file = OUTPUT / "reports" / label / "results.json"
    report = json.loads(file.read_text(encoding="utf-8"))
    statuses = {}

    def visit(suites):
        for suite in suites:
            for spec in suite.get("specs", []):
                match = re.match(r"AUTH-\d\d", spec["title"])
                if match:
                    test = spec["tests"][0]
                    runs = test["results"]
                    status = runs[-1]["status"] if runs else "skipped"
                    statuses[match.group()] = {"passed": "PASS", "skipped": "SKIP"}.get(status, "FAIL")
            visit(suite.get("suites", []))

    visit(report["suites"])
    if report.get("errors") or not statuses:
        raise ValueError(f"Playwright did not produce a complete {label} report.")
    return statuses


def pace_capture(cues, durations, verdict, end):
    # Let the last line describe the result after the evidence has appeared.
    # Speed up long unvoiced waits, keeping the footage under speech at real speed.
    last_index, last_start = cues[-1]
    cues[-1] = (last_index, max(last_start, verdict - 0.8))
    end = max(end, verdict + 2.5, cues[-1][1] + durations[last_index] + 0.65)
    gaps = []
    for (index, position), (_, next_position) in zip(cues, cues[1:]):
        speech_end = position + durations[index] + 0.25
        if next_position - speech_end > 2.5:
            gaps.append((speech_end, next_position, 0.66))

    def edited_time(time):
        return time - sum(proportion * max(0, min(time - start, stop - start))
                          for start, stop, proportion in gaps)

    expression = "T" + "".join(
        f"-{part}*clip(T-{start:.6f},0,{stop - start:.6f})" for start, stop, part in gaps
    )
    timed_cues = [(index, edited_time(start)) for index, start in cues]
    return timed_cues, edited_time(verdict), edited_time(end), f"setpts='({expression})/TB'"


def edit_auth_redirects(source, trim, cues, durations, end, mode):
    # The login screens share AuthShell's mint background. Sample its
    # gutter so the edit keeps each actual landing and shortens blank waits.
    rate = 10
    pixels = ffmpeg("-threads", "2", "-i", source, "-vf", "fps=10,crop=2:2:40:260,format=rgb24",
                    "-f", "rawvideo", "pipe:1", capture=True).stdout
    loading = None
    landing = None
    cuts = []
    for sample in range(0, len(pixels), 12):
        red, green, blue = pixels[sample:sample + 3]
        time = sample / (12 * rate) - trim
        if time < 0 or time > end:
            continue
        login_background = green > blue + 7 and green > red + 6
        if login_background and loading is not None:
            cut_start = max(loading, cues[-1][1]) if mode == "after-sign-out" else loading
            if (landing is not None or mode == "after-sign-out") and time - cut_start > 1.5:
                cuts.append((cut_start + 0.25, time - 0.25))
            landing = time
            loading = None
        elif not login_background and loading is None:
            loading = time
        elif login_background and landing is None:
            landing = time
    if landing is None or loading is not None:
        raise ValueError(f"{source.stem} did not end on the visible sign-in screen.")

    removed = sum(stop - start for start, stop in cuts)
    visible = landing - removed
    first = cues[0][1]
    second = max(visible + 0.2, first + durations[0] + 0.62)
    end = max(end - removed, second + durations[1] + 0.7)
    if cuts:
        select = "+".join(f"between(t,{start:.3f},{stop:.3f})" for start, stop in cuts)
        offset = "".join(f"-clip(T-{start:.3f},0,{stop - start:.3f})" for start, stop in cuts)
        filters = f"select='not({select})',setpts='(T{offset})/TB'"
    else:
        filters = "setpts=PTS"
    return [(0, first), (1, second)], second, end, filters


def build():
    BUILD.mkdir(parents=True, exist_ok=True)
    SUBTITLES.mkdir(parents=True, exist_ok=True)
    final_dir = OUTPUT / "final"
    final_dir.mkdir(parents=True, exist_ok=True)
    timings = json.loads((AUDIO / "timings.json").read_text(encoding="utf-8"))
    functional = results("functional")
    recorded = results("recording")
    dump(BUILD / "results.json", {"functional": functional, "recorded": recorded})
    subprocess.run(["node", "lib/cards.cjs"], cwd=ROOT, check=True)
    total = 0
    caption_track = []
    clips = []
    timeline = []
    expected_recorded = {scene["id"] for scene in SCENES if scene["id"].startswith("AUTH-")}
    if set(recorded) != expected_recorded:
        raise ValueError("Recorded test results do not match the scene definitions.")

    for scene in SCENES:
        scene_id = scene["id"]
        wav_durations = timings[scene_id]
        status = recorded.get(scene_id)
        trim = 0
        if status:
            source = OUTPUT / "raw" / f"{scene_id}.webm"
            timing = json.loads(source.with_suffix(".json").read_text(encoding="utf-8"))
            if not timing["success"] or status != "PASS":
                raise ValueError(f"{scene_id} did not finish its recorded assertions. Review the raw video and report before editing failure narration.")
            trim = timing["start"]
            cues = [(cue["index"], cue["position"] - trim) for cue in timing["cues"]]
            end = timing["end"] - trim
            verdict = timing["verified"] - trim
            if scene.get("shortenAuthLoading"):
                cues, verdict, end, pace = edit_auth_redirects(source, trim, cues, wav_durations, end,
                                                              scene["shortenAuthLoading"])
            else:
                cues, verdict, end, pace = pace_capture(cues, wav_durations, verdict, end)
            video = ["-ss", f"{trim:.3f}", "-threads", "2", "-i", source]
            filters = f"{pace},fps=30,scale=1680:944:flags=lanczos,pad=1920:1080:120:64:color=0x08372a,tpad=stop_mode=clone:stop_duration=14"
        else:
            cues = [(0, 0.58)]
            end = 0.58 + wav_durations[0] + 0.90
            verdict = 0
            video = ["-loop", "1", "-framerate", FPS, "-i", BUILD / f"{scene_id}.png"]
            filters = "fps=30"

        duration = math.ceil(end * FPS) / FPS
        captions = []
        for index, start in cues:
            for first, last, text in aligned_captions(scene, index):
                captions.append((start + first, min(duration, start + last), text))
        write_srt(SUBTITLES / f"{scene_id}.srt", captions)
        ass = f"{scene_id}.ass"
        write_ass(BUILD / ass, captions, scene, duration, status, verdict)
        paced = AUDIO / f"{scene_id}-synchronized.wav"
        combine_clips(scene_id, cues, duration, paced)
        for first, last, text in captions:
            caption_track.append((total + first, total + last, text))
        clip = f"{scene_id}.mov"
        ffmpeg(*video, "-i", paced, "-vf", f"{filters},ass={ass}", "-frames:v", round(duration * FPS), "-map", "0:v",
               "-map", "1:a", "-c:v", "libx264", "-preset", "fast", "-crf", 15, "-pix_fmt", "yuv420p",
               "-threads", 4, "-video_track_timescale", 30000, "-movie_timescale", RATE,
               "-c:a", "pcm_s16le", BUILD / clip)
        clips.append(clip)
        timeline.append({"scene": scene_id, "start": round(total, 3), "duration": round(duration, 3),
                         "rawTrim": round(trim, 3), "cues": cues, "status": status, "verdict": round(verdict, 3)})
        total += duration
        print(f"{scene_id}  {duration:.2f}s", flush=True)

    if not 90 <= total <= 180:
        raise ValueError(f"Pilot must be 90–180 seconds. Current duration is {total:.1f} seconds.")
    srt = SUBTITLES / "Serviqo-Authentication-Pilot.en.srt"
    write_srt(srt, caption_track)
    concat = BUILD / "concat.txt"
    concat.write_text("".join(f"file '{clip}'\nduration {round(scene['duration'] * FPS) / FPS:.6f}\n"
                              for clip, scene in zip(clips, timeline, strict=True)), encoding="ascii")
    final = final_dir / "Serviqo-Authentication-Pilot.mp4"
    rendered = BUILD / "final-render.mp4"
    # Each scene already contains an exact number of 30 fps frames. Mux
    # their packets directly to preserve the footage and avoid a second encode.
    ffmpeg("-f", "concat", "-safe", "1", "-threads", "2", "-i", concat, "-i", srt, "-map", "0:v", "-map", "0:a", "-map", "1:0",
           "-t", f"{total:.6f}", "-c:v", "copy", "-video_track_timescale", 30000,
           "-c:a", "aac", "-b:a", "192k", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:linear=false",
           "-ar", RATE, "-c:s", "mov_text", "-metadata:s:s:0", "language=eng", "-disposition:s:0", "0",
           "-metadata", "title=Serviqo | Web Authentication Pilot", "-metadata", "artist=COMSATS University Islamabad",
           "-movflags", "+faststart", rendered)
    rendered.replace(final)
    metadata = probe(final)
    dump(final_dir / "media-metadata.json", metadata)
    dump(final_dir / "timeline.json", timeline)
    print(final)


def verify():
    final_dir = OUTPUT / "final"
    final = final_dir / "Serviqo-Authentication-Pilot.mp4"
    qa = OUTPUT / "qa"
    qa.mkdir(parents=True, exist_ok=True)
    metadata = probe(final)
    streams = {stream["codec_type"]: stream for stream in metadata["streams"]}
    video, audio, subtitles = (streams[key] for key in ("video", "audio", "subtitle"))
    duration = float(metadata["format"]["duration"])
    timeline = json.loads((final_dir / "timeline.json").read_text(encoding="utf-8"))
    recorded = results("recording")
    checks = {
        "h264_1080p_30fps": video["codec_name"] == "h264"
        and (video["width"], video["height"]) == (1920, 1080)
        and abs(float(Fraction(video["avg_frame_rate"])) - FPS) < 0.02,
        "aac_48khz": audio["codec_name"] == "aac" and audio["sample_rate"] == str(RATE),
        "embedded_english_subtitles": subtitles["codec_name"] == "mov_text" and subtitles["tags"]["language"] == "eng",
        "duration_in_range_and_matches_edit": 90 <= duration <= 180
        and abs(duration - sum(scene["duration"] for scene in timeline)) < 0.12,
        "every_video_scene_has_matching_pass_evidence": all(
            scene["status"] == recorded[scene["scene"]]
            for scene in timeline if scene["status"]
        ),
    }
    volume = subprocess.run(
        [executable("ffmpeg"), "-hide_banner", "-nostdin", "-v", "info", "-xerror", "-threads", "2", "-i", str(final),
         "-map", "0:v", "-map", "0:a", "-af", "volumedetect", "-f", "null", "-"],
        check=True, capture_output=True, text=True, encoding="utf-8", errors="replace",
    ).stderr
    mean = float(re.search(r"mean_volume: ([-\d.]+) dB", volume).group(1))
    peak = float(re.search(r"max_volume: ([-\d.]+) dB", volume).group(1))
    checks["decodes_without_errors_and_has_audio_headroom"] = -32 < mean < -10 and peak < -0.1
    count = 0
    preceding_end = 0
    timings = json.loads((AUDIO / "timings.json").read_text(encoding="utf-8"))
    for scene, item in zip(SCENES, timeline, strict=True):
        scene_id = scene["id"]
        text = (SUBTITLES / f"{scene_id}.srt").read_text(encoding="utf-8").strip()
        caption_text = " ".join(cue.split("\n", 2)[2] for cue in text.split("\n\n"))
        assert caption_text == " ".join(scene["cues"]), f"Subtitle text differs from {scene_id} script."
        assert abs(wave_duration(AUDIO / f"{scene_id}-synchronized.wav") - item["duration"]) < 0.002
        for index, start in item["cues"]:
            for first, last, _ in aligned_captions(scene, index):
                caption_start = item["start"] + start + first
                caption_end = item["start"] + start + last
                assert caption_start >= preceding_end and caption_end > caption_start, "Overlapping or empty subtitle."
                assert last <= timings[scene_id][index] + 0.16 and caption_end <= duration
                preceding_end = caption_end
                count += 1
        if item["status"]:
            raw = probe(OUTPUT / "raw" / f"{scene_id}.webm")["streams"][0]
            assert (raw["width"], raw["height"]) == (1920, 1080), f"{scene_id} raw video resolution mismatch."
        stamp = item["start"] + min(item["duration"] - 0.5, item["verdict"] + 1.0)
        ffmpeg("-ss", stamp, "-i", final, "-frames:v", 1, "-update", "1", qa / f"{scene_id}.png")

    checks["subtitle_text_and_timing_validated_against_speech_marks"] = count > 0
    dump(qa / "checks.json", {"checks": checks, "durationSeconds": duration, "captions": count,
                              "meanVolumeDb": mean, "peakVolumeDb": peak, "frames": len(timeline)})
    if not all(checks.values()):
        raise ValueError("One or more media checks failed. See output/qa/checks.json.")
    print(f"Verified {duration:.2f}s, {count} subtitle cues, and {len(timeline)} representative frames.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["narrate", "build", "verify"])
    parser.add_argument("--voice", default="en-US-AndrewNeural")
    args = parser.parse_args()
    if args.command == "narrate":
        asyncio.run(narrate(args.voice))
    elif args.command == "build":
        build()
    else:
        verify()


if __name__ == "__main__":
    main()
