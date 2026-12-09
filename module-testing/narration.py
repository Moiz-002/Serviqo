"""Generate and time one speech clip for each module scene."""

import asyncio
import json
from pathlib import Path
import subprocess
import sys
import wave

import edge_tts

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / 'fyp-demo'))
from production import executable

AUDIO = ROOT / 'output/audio'
MODULES = json.loads((ROOT / 'modules.json').read_text(encoding='utf-8'))


async def generate(module, i, text, limiter):
    stem = AUDIO / f'M{module}-{i+1:02d}'
    mp3, wav, meta = (stem.with_suffix(ext) for ext in ('.mp3', '.wav', '.json'))
    if wav.exists() and meta.exists():
        previous = json.loads(meta.read_text(encoding='utf-8'))
        if previous['text'] == text:
            return previous
    words = []
    voice = 'en-US-AriaNeural'
    async with limiter:
        async def edge():
            communication = edge_tts.Communicate(text, voice, rate='-4%', boundary='WordBoundary')
            with mp3.open('wb') as stream:
                async for event in communication.stream():
                    if event['type'] == 'audio':
                        stream.write(event['data'])
                    if event['type'] == 'WordBoundary':
                        words.append({key: event[key] for key in ('offset', 'duration', 'text')})

        try:
            await asyncio.wait_for(edge(), 14)
            if not words:
                raise RuntimeError('Edge did not return timings')
            await asyncio.to_thread(subprocess.run, [executable('ffmpeg'), '-v', 'error', '-y', '-i', str(mp3),
                '-ar', '48000', '-ac', '1', str(wav)], check=True)
        except Exception:
            voice = 'Windows Speech System'
            words.clear()
            src = stem.with_suffix('.txt')
            src.write_text(text, encoding='utf-8')
            script = r"""Add-Type -AssemblyName System.Speech
$speech = [System.Speech.Synthesis.SpeechSynthesizer]::new()
$voices = $speech.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like 'en-*' }
if ($voices) { $speech.SelectVoice(($voices | Select-Object -First 1).VoiceInfo.Name) }
$speech.Rate = -1
$speech.SetOutputToWaveFile($env:SERVIQO_CUE_WAV)
$speech.Speak([IO.File]::ReadAllText($env:SERVIQO_CUE_TEXT))
$speech.Dispose()
"""
            import os
            env = {**os.environ, 'SERVIQO_CUE_WAV': str(wav), 'SERVIQO_CUE_TEXT': str(src)}
            await asyncio.to_thread(subprocess.run, ['powershell.exe', '-NoProfile', '-Command', script],
                                    check=True, env=env)
        with wave.open(str(wav), 'rb') as stream:
            duration = stream.getnframes() / stream.getframerate()
        if duration < 2:
            raise ValueError(f'Clip too short: {stem.name}')
        data = {'text': text, 'voice': voice, 'duration': duration, 'words': words}
        meta.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        return data


async def main():
    AUDIO.mkdir(parents=True, exist_ok=True)
    limiter = asyncio.Semaphore(8)
    ids = sys.argv[1:] or list(MODULES)
    jobs = [generate(mid, i, text, limiter) for mid in ids for i, text in enumerate(MODULES[mid]['cues'])]
    outcomes = await asyncio.gather(*jobs)
    print(f'{len(outcomes)} narration clips · {sum(item["duration"] for item in outcomes):.1f} seconds · '
          + ', '.join(sorted({item['voice'] for item in outcomes})), flush=True)


if __name__ == '__main__':
    asyncio.run(main())
