"""Package the brand guide and separately importable desktop, web and app files."""

import argparse
import csv
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path
import re
from shutil import copy2
from zipfile import ZIP_DEFLATED, ZipFile

from brand import guide
from scenes import WHITE, from_flutter, from_pdf, svg_text
from sketch import write_sketch


ROOT = Path(__file__).resolve().parents[2]
RUNTIME = ROOT/'figma-handoff/.runtime'
OUTPUT = ROOT/'figma-handoff/output'

FLUTTER_LABELS = {
    'fig-4-08a-mobile-login': 'Sign in', 'fig-4-08b-mobile-registration': 'Registration profile',
    'fig-4-09a-mobile-worker-dashboard': 'Worker dashboard', 'fig-4-09b-mobile-customer-dashboard': 'Customer dashboard',
    'fig-4-18a-mobile-job-tracking': 'Job tracking', 'fig-4-18b-mobile-messaging': 'Conversation',
    'fig-4-19-mobile-payment': 'Job payment', 'fig-4-29a-mobile-password-recovery': 'Password recovery',
    'fig-4-29b-mobile-worker-setup': 'Worker setup', 'fig-4-30a-mobile-job-posting': 'Post a job',
    'fig-4-30b-mobile-job-discovery': 'Browse jobs', 'fig-4-31a-mobile-proposal-form': 'Submit a proposal',
    'fig-4-31b-mobile-proposal-review': 'Review proposals', 'fig-4-32a-mobile-notifications': 'Notifications',
    'fig-4-32b-mobile-worker-profile': 'Worker profile', 'fig-4-33a-mobile-recommendations': 'Invite recommendations',
    'fig-4-33b-mobile-assistant': 'AI assistant', 'fig-4-34a-mobile-payment-history': 'Payment history',
    'fig-4-34b-mobile-withdrawal': 'Worker withdrawals', 'fig-4-37a-mobile-home': 'Mobile home',
    'fig-4-37b-mobile-account': 'Account', 'fig-4-39a-mobile-code-sign-in': 'Code sign in',
    'fig-4-39b-mobile-worker-identity': 'Worker identity verification',
    'fig-4-40a-mobile-pricing': 'Pricing guidance', 'fig-4-40b-mobile-receipt': 'Payment receipt',
    'intro-onboarding': 'Onboarding introduction', 'signup-verify': 'Registration verification',
    'signup-password': 'Registration password', 'signup-success': 'Registration success',
    'worker-public': 'Public worker profile', 'error-state': 'App error state',
}

FLOW_ORDER = ('Brand', 'Public & access', 'Customer', 'Worker', 'Marketplace', 'Coordination & payments', 'Admin', 'Account & support')


def section(slug, role):
    name = re.sub(r'^fig-4-\d+[a-z]?-mobile-','',slug)
    if role == 'admin':
        return 'Admin'
    if any(word in name for word in ('payment','receipt','message','tracking','notification','conversation','withdrawal')):
        return 'Coordination & payments'
    if any(word in name for word in ('support','settings','account','assistant','profile','legal','terms','privacy','error')):
        return 'Account & support'
    if any(word in name for word in ('signup','login','sign-in','password','onboarding','verification','splash','code-sign','register','registration')):
        return 'Public & access'
    if role in ('customer','worker'):
        return role.title()
    if name.startswith(('hire','worker-','job-discovery','job-posting','proposal','compare','confirm')):
        return 'Marketplace'
    return 'Public & access'


def web_scenes(subdir, size):
    data = json.loads((RUNTIME/'web/manifest.json').read_text(encoding='utf-8'))
    folder = RUNTIME/'web'/subdir
    for sample in data:
        slug, title, role = (sample[key] for key in ('slug','title','role'))
        if sample.get('error'):
            print(f'Skipped {subdir}/{slug} due to capture error',flush=True)
            continue
        png = folder/(slug+'.png')
        pdf = png.with_suffix('.pdf')
        if not (png.exists() and pdf.exists()):
            raise FileNotFoundError(pdf)
        items = from_pdf(pdf,size)
        if sum(item['kind']=='text' for item in items)<2:
            raise ValueError(f'Unexpectedly sparse render: {pdf}')
        yield dict(slug=slug,title=title,section=section(slug,role),size=size,background=WHITE,items=items,
                   source=sample['route'],ref=png,role=role)


def flutter_scenes():
    for labels in sorted((RUNTIME/'native').glob('*.json')):
        slug = labels.stem
        title = FLUTTER_LABELS.get(slug,slug.replace('-',' ').capitalize())
        role = next((r for r in ('customer','worker') if r in slug),'shared')
        size = (393,852)
        png = labels.with_suffix('.png')
        items = from_flutter(png,labels,size,artwork=slug=='intro-onboarding')
        yield dict(slug=slug,title=title,section=section(slug,role),size=size,background=WHITE,items=items,
                   source='Flutter widget fixture',ref=png,role=role)


def package_group(stage, key, friendly, loader, previews):
    scenes = list(loader())
    scenes.sort(key=lambda s: FLOW_ORDER.index(s['section']) if s['section'] in FLOW_ORDER else -1)
    destination = stage/'Import into Figma'/f'{key} {friendly}.sketch'
    destination.parent.mkdir(exist_ok=True,parents=True)
    write_sketch(destination,scenes)
    folder = stage/'Individual SVGs'/f'{key} {friendly}'
    folder.mkdir(exist_ok=True,parents=True)
    reference = stage/'Screen references'/f'{key} {friendly}'
    if previews:
        reference.mkdir(exist_ok=True,parents=True)
    rows = []
    for scene in scenes:
        slug = scene['slug']
        (folder/(slug+'.svg')).write_text(svg_text(scene),encoding='utf-8')
        if previews and 'ref' in scene:
            copy2(scene['ref'],reference/(slug+'.png'))
        stats = Counter(layer['kind'] for layer in scene['items'])
        rows.append([friendly,scene['section'],scene['title'],scene.get('role',''),scene.get('source',''),
                     *scene['size'],stats['text'],stats['vector'],stats['image'],slug])
    print(f'{friendly}: {len(scenes)} artboards, {sum(row[7] for row in rows)} text layers',flush=True)
    return rows


def desktop_scenes():
    return web_scenes('desktop',(1440,960))


def responsive_scenes():
    return web_scenes('responsive',(390,844))


def brand_scenes():
    return guide(ROOT,RUNTIME)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--only',choices=['brand','desktop','responsive','flutter'])
    parser.add_argument('--reuse-flutter',action='store_true',help='keep the already packaged Flutter design')
    args = parser.parse_args()
    stage = OUTPUT/'Serviqo Figma Handoff'
    stage.mkdir(exist_ok=True,parents=True)
    groups = [('brand','01','Brand Guide',brand_scenes,False),
              ('desktop','02','Web Desktop',desktop_scenes,True),
              ('responsive','03','Web Responsive',responsive_scenes,True),
              ('flutter','04','Flutter App',flutter_scenes,True)]
    if args.only:
        package_group(stage,*next(group[1:] for group in groups if group[0]==args.only))
        return
    previous = []
    if args.reuse_flutter:
        with (stage/'Screen Index.csv').open(encoding='utf-8-sig',newline='') as stream:
            previous = [row for row in csv.reader(stream) if row[0]=='Flutter App']
        groups = [group for group in groups if group[0]!='flutter']
    with ProcessPoolExecutor(max_workers=4) as workers:
        futures = [workers.submit(package_group,stage,*group[1:]) for group in groups]
        report = [row for future in futures for row in future.result()]+previous
    with (stage/'Screen Index.csv').open('w',encoding='utf-8-sig',newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(['Design file','Page','Artboard','Role','Source route or fixture','Width','Height',
                         'Text layers','Vector layers','Image layers','Asset name'])
        writer.writerows(report)
    fonts = stage/'Fonts'/'Figtree'
    fonts.mkdir(exist_ok=True,parents=True)
    for path in (ROOT.parent/'serviqo-app-main/assets/google_fonts').glob('*'):
        if path.suffix in ('.ttf','.txt'):
            copy2(path,fonts/path.name)
    # Noto Naskh Arabic is optional. The importer can map it to an installed family.
    font_source = RUNTIME/'fonts'
    if font_source.exists():
        arabic = stage/'Fonts'/'Noto Naskh Arabic'
        arabic.mkdir(exist_ok=True,parents=True)
        for path in font_source.iterdir():
            if path.suffix in ('.ttf','.txt'):
                copy2(path,arabic/path.name)
    assets = stage/'Brand Assets'
    assets.mkdir(exist_ok=True)
    for path in (ROOT/'frontend/public/brand').glob('logo-*.png'):
        copy2(path,assets/path.name)
    copy2(ROOT.parent/'serviqo-app-main/assets/images/app_icon.png',assets/'app-icon.png')
    copy2(ROOT/'figma-handoff/source/Start Here.md',stage/'Start Here.md')
    with ZipFile(OUTPUT/'Serviqo-Figma-Handoff.zip','w',compression=ZIP_DEFLATED,compresslevel=5) as archive:
        for path in sorted(stage.rglob('*')):
            if path.is_file():
                archive.write(path,path.relative_to(stage.parent).as_posix())


if __name__ == '__main__':
    main()
