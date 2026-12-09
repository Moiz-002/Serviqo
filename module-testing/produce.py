"""Cut the module recordings, render branded cards, and verify presentation MP4s."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
from functools import lru_cache
from html import escape
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import sys
from textwrap import wrap

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent
sys.path.insert(0, str(REPO / 'fyp-demo'))
from production import executable, probe, write_srt, write_ass

OUTPUT = ROOT / 'output'
RAW, AUDIO, REPORTS = (OUTPUT / name for name in ('raw','audio','reports'))
FINAL, SUBTITLES = (OUTPUT / name for name in ('videos','subtitles'))
STUDIO = ROOT / '.runtime' / 'edit'
NATIVE = REPO / 'figma-handoff/.runtime/native'
WEB_REFERENCE = REPO / 'figma-handoff/.runtime/web/desktop'
MODULES = json.loads((ROOT/'modules.json').read_text(encoding='utf-8'))
FONT_DIR = REPO.parent/'serviqo-app-main/assets/google_fonts'
SIZE = (1920, 1080)
WHITE, LIGHT, BORDER = '#FFFFFF', '#C6E9B4', '#367057'
FOCUS, DEEP = '#0E4B35', '#04241B'

WEB_REFERENCE_SLUGS = {'02':'worker-profile','03':'customer-jobs','04':'customer-job-offers',
                       '05':'customer-messages','06':'customer-payments','08':'admin-dashboard',
                       '09':'customer-job-offers','10':'customer-post-job','11':'assistant'}

NATIVE_LABELS = {
    'fig-4-09b-mobile-customer-dashboard':'Customer dashboard','fig-4-09a-mobile-worker-dashboard':'Worker dashboard',
    'fig-4-32b-mobile-worker-profile':'Worker profile','fig-4-39b-mobile-worker-identity':'Identity verification',
    'fig-4-40b-mobile-receipt':'Test payment receipt','fig-4-19-mobile-payment':'Payment screen',
    'fig-4-33a-mobile-recommendations':'Recommendations','fig-4-33b-mobile-assistant':'Serviqo assistant',
    'fig-4-40a-mobile-pricing':'Pricing Advisor','fig-4-34a-mobile-payment-history':'Payment history',
}


def read(path, default=None):
    return json.loads(path.read_text(encoding='utf-8')) if path.is_file() else default


def call(*args, cwd=None):
    subprocess.run([executable('ffmpeg'),'-hide_banner','-loglevel','error','-nostdin','-y',
                    '-filter_threads','2','-filter_complex_threads','2',*map(str,args)], cwd=cwd, check=True)


@lru_cache(maxsize=36)
def font(size, weight='Medium'):
    return ImageFont.truetype(str(FONT_DIR/f'Figtree-{weight}.ttf'),size)


def text(draw, xy, value, size, fill=WHITE, weight='Medium', anchor=None):
    draw.text(xy,value,font=font(size,weight),fill=fill,anchor=anchor)


def linewrap(draw, value, sz, max_width, weight='Medium'):
    output, line = [], ''
    for word in value.split():
        candidate = f'{line} {word}'.strip()
        if line and draw.textlength(candidate,font=font(sz,weight)) > max_width:
            output.append(line)
            line = word
        else:
            line = candidate
    return output+[line]


@lru_cache(maxsize=1)
def backdrop():
    palette = [(4,36,27),(14,75,53)]
    gradient = Image.new('RGB',(1920,1))
    gradient.putdata([tuple(round(a+(b-a)*i/1919) for a,b in zip(*palette)) for i in range(1920)])
    return gradient.resize(SIZE)


@lru_cache(maxsize=1)
def logo():
    image = Image.open(REPO/'frontend/public/brand/logo-mark-reversed.png').convert('RGBA')
    return ImageOps.contain(image,(58,58),Image.Resampling.LANCZOS)


def base(mid, part=None, label=None):
    image = backdrop().copy()
    draw = ImageDraw.Draw(image)
    image.paste(logo(),(94,58),logo())
    text(draw,(170,58),'Serviqo',46,weight='Bold')
    text(draw,(1824,66),'COMSATS University Islamabad',29,anchor='ra',weight='Bold')
    text(draw,(1824,105),'Department of Computer Science',21,LIGHT,anchor='ra')
    draw.line((94,145,1826,145),fill=BORDER,width=2)
    if part:
        text(draw,(94,164),f'M{mid}-{part}   /   {label}',29,weight='Bold')
    return image,draw


def intro(mid, module, file):
    image,draw = base(mid)
    text(draw,(94,267),f'MODULE {mid}    •    {module["scope"].upper()}',30,LIGHT,'Bold')
    for index,line in enumerate(linewrap(draw,module['title'],108,1580,'ExtraBold')):
        text(draw,(92,342+index*115),line,108,weight='ExtraBold')
    text(draw,(98,654),'Automated functional testing and demonstration',34,LIGHT)
    draw.line((94,816,1826,816),fill=BORDER,width=2)
    text(draw,(96,848),'FYP 100% Implementation',29,weight='Bold')
    image.save(file)


def outcome(items):
    return Counter(case['status'] for case in items)


def metrics(draw, x, y, label, counts):
    draw.rounded_rectangle((x,y,x+530,y+223),radius=26,fill='#F0F8ED')
    text(draw,(x+26,y+25),label,24,FOCUS,'Bold')
    text(draw,(x+26,y+69),f'{counts["PASS"]} passed',52,DEEP,'ExtraBold')
    text(draw,(x+26,y+154),f'{counts["FAIL"]} failed     {counts["SKIP"]} skipped',25,
         '#9A231B' if counts['FAIL'] else FOCUS,'Bold')


def outro(mid, file, backend, web, flutter):
    image,draw = base(mid)
    text(draw,(95,250),'Observed test results',87,weight='ExtraBold')
    metrics(draw,95,425,'Backend and integration',outcome(backend))
    secondary = flutter if mid=='07' else web
    secondary_label = 'Flutter automated tests' if mid=='07' else 'Playwright browser check'
    if secondary:
        metrics(draw,658,425,secondary_label,outcome(secondary))
    text(draw,(96,720),'Isolated fixtures  •  Reproducible commands  •  HTML and JSON test evidence',32,LIGHT)
    footer={'06':'Payment records use controlled fixtures and the gateway integration is mocked.',
            '07':'Flutter widgets and the shared API are tested with separate harnesses.',
            '09':'Recommendation regressions use controlled service responses.',
            '11':'Live voice and external provider services are outside this recording.'}.get(mid,'Serviqo FYP · Automated module verification')
    text(draw,(96,802),footer,26)
    image.save(file)


def label_native(key):
    return NATIVE_LABELS.get(key,re.sub(r'^fig-4-\d+[a-z]?-mobile-','',key).replace('-',' ').capitalize())


def mobile_card(mid, file, names):
    image,draw = base(mid,'02','Flutter widget fixtures')
    slots = len(names)
    col_width = 315
    for i,name in enumerate(names):
        screenshot = RAW/'flutter'/(name+'.png')
        if not screenshot.is_file():
            raise FileNotFoundError(screenshot)
        x = (1920-slots*col_width)//2+col_width*i
        content = ImageOps.contain(Image.open(screenshot).convert('RGB'),(280,681),Image.Resampling.LANCZOS)
        left = x+(col_width-content.width)//2
        draw.rounded_rectangle((left-6,216,left+content.width+6,216+content.height+12),radius=23,
                               fill='#082E24',outline='#8FCF91',width=2)
        image.paste(content,(left,222))
        text(draw,(x+col_width//2,222+content.height+30),label_native(name),24,anchor='ma',weight='Bold')
    image.save(file)


def web_card(mid, file, screenshot, label, reference=False):
    image,draw = base(mid,'01','Browser reference capture' if reference else 'Playwright browser evidence')
    text(draw,(1825,170),label,24,LIGHT,anchor='ra')
    img = ImageOps.contain(Image.open(screenshot).convert('RGB'),(1640,794),Image.Resampling.LANCZOS)
    image.paste(img,((1920-img.width)//2,218))
    image.save(file)


def get_web_result(mid):
    def walk(suites):
        for suite in suites:
            for spec in suite.get('specs',[]):
                if not spec['title'].startswith(f'M{mid}-WEB'):
                    continue
                test = spec['tests'][0]
                runs = test.get('results',[])
                result = runs[-1]['status'] if runs else 'skipped'
                yield {'name':spec['title'],'source':'web.spec.cjs',
                       'status':{'passed':'PASS','skipped':'SKIP'}.get(result,'FAIL')}
            yield from walk(suite.get('suites',[]))
    for filename in ('playwright-recheck.json','playwright.json'):
        report = read(REPORTS/filename,{})
        cases = list(walk(report.get('suites',[])))
        if cases:
            return cases
    return []


def plan_captions(meta, start):
    phrases = wrap(meta['text'],width=62,break_long_words=False,break_on_hyphens=False)
    timed = meta['words']
    if len(timed) == sum(len(phrase.split()) for phrase in phrases):
        pos = 0
        for phrase in phrases:
            first = timed[pos]
            pos += len(phrase.split())
            last = timed[pos-1]
            stamp = lambda w: w['offset']/10_000_000
            a = stamp(first)
            b = stamp(last)+last['duration']/10_000_000+.08
            if pos < len(timed):
                b = min(b,stamp(timed[pos]))
            yield start+a,start+min(meta['duration'],b),phrase
    else:
        entire = sum(map(len,phrases))
        t = .10
        available = meta['duration']-.3
        for phrase in phrases:
            duration = available * len(phrase)/entire
            yield start+t,start+t+duration,phrase
            t += duration


def render(mid):
    module = MODULES[mid]
    folder = STUDIO/f'M{mid}'
    folder.mkdir(parents=True,exist_ok=True)
    backend = read(REPORTS/f'{mid}.json',{})['cases']
    web = get_web_result(mid)
    flutter = read(REPORTS/'flutter.json',{}).get('cases',[])
    if mid!='07' and not web:
        raise ValueError(f'Playwright report is missing case M{mid}-WEB')
    audio = [(AUDIO/f'M{mid}-{i:02d}.wav',read(AUDIO/f'M{mid}-{i:02d}.json')) for i in range(1,5)]
    slots = [max(seconds,round(meta['duration']+2.3,1)) for seconds,(_,meta) in zip((14,30,31,15),audio)]
    captions, timeline = [], []
    t = 0
    for i,((track,meta),seconds) in enumerate(zip(audio,slots)):
        start = t+1.12
        captions.extend(plan_captions(meta,start))
        timeline.append({'scene':i+1,'start':t,'end':t+seconds,'voice':meta['voice'],
                         'narrationStart':start,'narrationEnd':start+meta['duration']})
        t += seconds

    audio_inputs = [part for file,_ in audio for part in ('-i',file)]
    filters = [f'[{i}:a]aresample=48000,aformat=channel_layouts=mono,adelay=1120,apad,atrim=0:{d}[a{i}]'
               for i,d in enumerate(slots)]
    filters.append(''.join(f'[a{i}]' for i in range(4))+'concat=n=4:v=0:a=1[a]')
    track = folder/'narration.m4a'
    call(*audio_inputs,'-filter_complex',';'.join(filters),'-map','[a]','-c:a','aac','-b:a','144k',track)

    first,last = folder/'intro.png',folder/'outro.png'
    intro(mid,module,first)
    outro(mid,last,backend,web,flutter)
    segments = [(first,slots[0],None)]
    marks = read(RAW/f'M{mid}.json',[])
    footage = RAW/f'M{mid}.webm'
    if mid!='07':
        if marks and footage.exists():
            total = float(probe(footage)['format']['duration'])
            each = slots[1]/len(marks)
            for i,mark in enumerate(marks):
                card = folder/f'web-{i}.png'
                web_card(mid,card,RAW/mark['file'],mark['label'])
                start = max(0,min(total-.4,mark['time']-3.0))
                length = min(4.0,max(0,total-start-.15))
                if length>=1:
                    segments.append((footage,length,start))
                else:
                    length = 0
                segments.append((card,each-length,None))
        else:
            card = folder/'web-reference.png'
            web_card(mid,card,WEB_REFERENCE/(WEB_REFERENCE_SLUGS[mid]+'.png'),'Reference view · Recorded attempt in report',True)
            segments.append((card,slots[1],None))
    else:
        card = folder/'mobile-roles.png'
        mobile_card(mid,card,module['native'][:3])
        segments.append((card,slots[1],None))

    names = module['native'][3:] if mid=='07' else module['native']
    if names:
        if len(names)>4:
            groups=[names[:3],names[3:]]
        else:
            groups=[names]
        for i,group in enumerate(groups):
            card=folder/f'mobile-{i}.png'
            mobile_card(mid,card,group)
            segments.append((card,slots[2]/len(groups),None))
    else:
        references = [('admin-users','Account management'),('admin-verification','Verification review'),('admin-disputes','Dispute handling')]
        for i,(slug,label) in enumerate(references):
            card=folder/f'admin-{i}.png'
            web_card(mid,card,WEB_REFERENCE/(slug+'.png'),label,True)
            segments.append((card,slots[2]/len(references),None))
    segments.append((last,slots[3],None))

    name = f'Serviqo-M{mid}-{module["slug"]}'
    write_srt(SUBTITLES/(name+'.srt'),captions)
    write_ass(folder/'captions.ass',captions)
    inputs, graph = [], []
    total_frames = 0
    for i,(file,duration,seek) in enumerate(segments):
        frames = max(1,round(duration*30))
        total_frames += frames
        if seek is None:
            inputs.extend(['-threads',1,'-loop',1,'-framerate',1,'-t',math.ceil(frames/30)+1,'-i',file])
            scale = 'scale=1920:1080'
        else:
            inputs.extend(['-threads',1,'-ss',seek,'-t',frames/30,'-i',file])
            scale = 'scale=1800:1012,pad=1920:1080:60:20:0x04241B'
        graph.append(f'[{i}:v]{scale},fps=30,setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=0.09,trim=end_frame={frames},setpts=PTS-STARTPTS[v{i}]')
    graph.append(''.join(f'[v{i}]' for i in range(len(segments)))+f'concat=n={len(segments)}:v=1:a=0,ass=captions.ass[v]')
    dest = FINAL/(name+'.mp4')
    temporary = folder/'render.mp4'
    call(*inputs,'-i',track,'-filter_complex',';'.join(graph),'-map','[v]','-map',f'{len(segments)}:a',
         '-c:v','libx264','-preset','ultrafast','-crf','21','-pix_fmt','yuv420p','-threads','3','-c:a','copy',
         '-movflags','+faststart','-t',total_frames/30,temporary,cwd=folder)
    meta = probe(temporary)
    duration = float(meta['format']['duration'])
    streams = {stream['codec_type']:stream for stream in meta['streams']}
    video,audio_stream = streams['video'],streams['audio']
    assert (video['codec_name'],video['width'],video['height'],video['r_frame_rate'])==('h264',1920,1080,'30/1')
    assert audio_stream['codec_name']=='aac' and 89.8<=duration<=180 and captions[-1][1]<duration
    assert all(a>=0 and b>a and (not i or a>=captions[i-1][1]-.015) for i,(a,b,_) in enumerate(captions))
    temporary.replace(dest)
    checks = {'module':mid,'video':dest.name,'seconds':duration,'captions':len(captions),
              'resolution':[1920,1080],'frameRate':30,'videoCodec':'h264','audioCodec':'aac',
              'timeline':timeline,'backend':dict(outcome(backend)),'browser':dict(outcome(web)),
              'flutter':dict(outcome(flutter)) if mid=='07' else {},'recordedBrowserScenes':len(marks)}
    (REPORTS/f'M{mid}-media.json').write_text(json.dumps(checks,indent=2),encoding='utf-8')
    print(f'M{mid}: {duration:.1f}s · {len(captions)} captions · {len(marks)} Playwright evidence states',flush=True)
    return checks


def report_index():
    summary = []
    html = ['<!doctype html><meta charset="utf-8"><title>Serviqo module test reports</title>',
            '<style>body{max-width:1120px;margin:40px auto;padding:0 24px;background:#f5f8f3;font:16px system-ui;color:#17332a}h1,h2{color:#0e4b35}a{color:#246341}details{margin:12px 0;padding:15px;background:white;border-radius:11px}li{margin:7px 0}.FAIL{color:#a31610}</style>',
            '<h1>Serviqo · Automated module testing</h1><p>COMSATS University Islamabad · FYP 100% Implementation</p>',
            '<p><a href="playwright-html/index.html">Playwright HTML report</a> · <a href="flutter.json">Flutter report</a></p>',
            '<p><a href="../videos/Serviqo-M01-authentication.mp4">M01 · Authentication pilot</a></p>']
    if (REPORTS/'ai-rules.xml').exists():
        html.append('<p><a href="ai-rules.xml">Python AI regression JUnit report</a></p>')
    if (REPORTS/'playwright-recheck.json').exists():
        html.append('<p><a href="playwright-recheck-html/index.html">Targeted Playwright rerun</a></p>')
    for mid,module in sorted(MODULES.items()):
        backend = read(REPORTS/f'{mid}.json',{}).get('cases',[])
        web = get_web_result(mid)
        media = read(REPORTS/f'M{mid}-media.json')
        counts = outcome(backend+web)
        summary.append({'module':mid,'title':module['title'],'backend':dict(outcome(backend)),
                        'browser':dict(outcome(web)),'media':media})
        html.append(f'<details><summary>M{mid} · {escape(module["title"])} · {counts["PASS"]} passed, {counts["FAIL"]} failed, {counts["SKIP"]} skipped</summary>')
        if media:
            html.append(f'<p><a href="../videos/{media["video"]}">Video</a> · <a href="M{mid}-media.json">Media verification</a></p>')
        html.append(f'<p><a href="{mid}.json">Backend JSON</a></p><ul>')
        for item in backend+web:
            html.append(f'<li class="{item["status"]}"><strong>{item["status"]}</strong> · {escape(item["name"])}'
                        + (f'<br>{escape(item["error"])}' if item.get('error') else '')+'</li>')
        html.append('</ul></details>')
    (REPORTS/'index.html').write_text('\n'.join(html),encoding='utf-8')
    (REPORTS/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')


def verify_all():
    videos = sorted(FINAL.glob('Serviqo-M*.mp4'))
    assert len(videos)==11, f'Expected 11 videos, found {len(videos)}'
    for file in videos:
        mid = file.name.split('-')[1][1:]
        streams = {s['codec_type']:s for s in probe(file)['streams']}
        video,audio = streams['video'],streams['audio']
        assert (video['width'],video['height'],video['codec_name'],video['r_frame_rate'],audio['codec_name']) == (
            1920,1080,'h264','30/1','aac'), file.name
        srt = SUBTITLES/(file.stem+'.srt')
        assert srt.stat().st_size>0, srt.name
        if mid!='01':
            media = read(REPORTS/f'M{mid}-media.json')
            assert media['video']==file.name and media['browser']==dict(outcome(get_web_result(mid))), mid
        print(f'Verified {file.name}',flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('ids',nargs='*',choices=None)
    parser.add_argument('--report-only',action='store_true')
    parser.add_argument('--verify-only',action='store_true')
    args = parser.parse_args()
    for path in (FINAL,SUBTITLES,REPORTS,STUDIO):
        path.mkdir(parents=True,exist_ok=True)
    if args.verify_only:
        verify_all()
        return
    if not args.report_only:
        ids = args.ids or sorted(MODULES)
        mobile = RAW/'flutter'
        mobile.mkdir(parents=True,exist_ok=True)
        for name in {name for mid in ids for name in MODULES[mid]['native']}:
            destination = mobile/(name+'.png')
            source = NATIVE/destination.name
            if source.is_file():
                shutil.copy2(source,destination)
            if not destination.is_file():
                raise FileNotFoundError(f'Missing Flutter fixture: {destination.name}')
        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(render,ids))
        pilot = REPO/'fyp-demo/output/final/Serviqo-Authentication-Pilot.mp4'
        if pilot.is_file():
            shutil.copy2(pilot,FINAL/'Serviqo-M01-authentication.mp4')
        pilot_subtitles = REPO/'fyp-demo/output/subtitles/Serviqo-Authentication-Pilot.en.srt'
        if pilot_subtitles.is_file():
            shutil.copy2(pilot_subtitles,SUBTITLES/'Serviqo-M01-authentication.srt')
    report_index()


if __name__=='__main__':
    main()
