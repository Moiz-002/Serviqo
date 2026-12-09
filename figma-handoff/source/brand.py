"""Build the presentation brand guide from the repository palette and assets."""

import json
import re
import subprocess

import fitz
import numpy as np
from PIL import Image

from scenes import WHITE, bitmap, contours, from_pdf, rect, rgba, text_layer


def guide(root, runtime):
    source = (root/'frontend/src/app/globals.css').read_text(encoding='utf-8')
    hex_tokens = dict(re.findall(r'--([a-z0-9-]+):\s*(#[A-Fa-f0-9]{6});', source))
    palette = {name:rgba(value) for name,value in hex_tokens.items()}
    green, leaf, ink, muted = [palette[name] for name in ('green-800','green-500','neutral-900','neutral-600')]
    wash, border = palette['neutral-25'], palette['neutral-200']
    logo = root/'frontend/public/brand'

    def artboard(key, title, note):
        items = [rect(0,0,1200,144,green), text_layer('SERVIQO  /  DESIGN SYSTEM',56,29,14,palette['green-200'],700),
                 text_layer(title,56,56,39,WHITE,800), text_layer(note,56,110,15,WHITE,500),
                 text_layer('COMSATS University Islamabad  /  FYP 100% implementation',56,749,13,muted,600)]
        return dict(slug=key, title=title, section='Serviqo brand guide', size=(1200,790), background=wash, items=items)

    def label(items, word, x, y, size=14, color=muted, weight=600):
        items.append(text_layer(word,x,y,size,color,weight))

    def asset(items, file, x, y, sz):
        image = Image.open(file).convert('RGBA')
        image = image.crop(image.getbbox())
        image.thumbnail((sz,sz),Image.Resampling.LANCZOS)
        data = np.asarray(image)
        items.extend(contours(data[:,:,:3], palette=9, alpha=data[:,:,3]>105, offset=(x,y), min_area=2.0))

    identities = artboard('brand-identity','Identity & typography','Approved project artwork and type families used across Serviqo.')
    items = identities['items']
    for i,(bg,rev,caption) in enumerate(((WHITE,False,'Primary lockup'),(green,True,'Reversed lockup'))):
        x=56+i*552
        items.append(rect(x,184,536,224,bg,20,border,'Logo card'))
        asset(items, logo/('logo-mark-reversed.png' if rev else 'logo-mark.png'),x+45,237,68)
        label(items,'Servi',x+134,233,51,WHITE if rev else green,800)
        label(items,'qo',x+243,233,51,palette['green-300'] if rev else leaf,800)
        label(items,caption,x+45,345,15,WHITE if rev else muted,600)
    label(items,'Figtree',56,450,32,ink,800)
    label(items,'Aa Bb Cc  0123456789',56,503,30,green,700)
    label(items,'400 Regular  •  500 Medium  •  600 Semibold',56,570,16,muted)
    label(items,'700 Bold  •  800 Extrabold',56,606,16,muted)
    label(items,'Noto Naskh Arabic',608,450,32,ink,800)
    label(items,'اردو زبان',608,503,34,green,700)
    label(items,'Urdu interface labels and right-to-left text',608,570,16,muted)
    label(items,'Display 32–48  /  heading 20–28  /  body 14–16',56,676,16,green,700)

    swatches = artboard('brand-palette','Color palette','Project colors with brand, neutral and semantic usage.')
    items = swatches['items']
    for row,(title,blocks) in enumerate((
        ('Brand', [('green-800','Primary'),('green-500','Leaf accent'),('green-700','Hover'),('green-900','Pressed'),('green-50','Soft surface'),('green-100','Tint')]),
        ('Surfaces & type', [('neutral-0','White'),('neutral-25','Background'),('neutral-200','Border'),('neutral-400','Muted'),('neutral-600','Secondary type'),('neutral-900','Primary type')]),
        ('Semantic', [('green-600','Success'),('yellow-600','Warning'),('red-600','Error'),('blue-500','Information'),('purple-50','Assistive surface'),('star','Rating')]),
    )):
        y=174+row*183
        label(items,title,56,y,23,ink,800)
        for i,(token,name) in enumerate(blocks):
            x=56+i*184
            items.append(rect(x,y+37,164,70,palette[token],12,border,name+' swatch'))
            label(items,name,x,y+115,15,ink,700)
            label(items,hex_tokens[token].upper(),x,y+136,13,muted,500)

    controls = artboard('brand-controls','Controls & layout','Editable examples of the shared button, field, status and card patterns.')
    items = controls['items']
    label(items,'Buttons',56,176,25,ink,800)
    buttons = [('Primary',green,WHITE,None),('Leaf',leaf,palette['green-900'],None),
               ('Secondary',WHITE,ink,palette['neutral-300']),('Quiet',palette['green-50'],green,None),
               ('Danger',palette['red-500'],WHITE,None),('Disabled',border,palette['neutral-500'],None)]
    for i,(caption,bg,fg,edge) in enumerate(buttons):
        x=56+184*i
        items.append(rect(x,225,162,48,bg,24,edge,caption+' button'))
        label(items,caption,x+22,239,16,fg,700)
    label(items,'Buttons are pill-shaped. XL 56 px  /  LG 48 px  /  MD 40 px  /  SM 36 px',56,292,15,muted,500)
    label(items,'Form fields',56,351,25,ink,800)
    for i,(caption,example,edge) in enumerate((('Default','demo@example.test',border),
                                                  ('Focused','Demo Customer',green),
                                                  ('Validation','Enter a valid phone number',palette['red-600']))):
        x=56+i*368
        label(items,caption,x,398,14,ink,700)
        items.append(rect(x,426,340,48,WHITE,12,edge,caption+' field'))
        label(items,example,x+16,441,14,muted,500)
    label(items,'Job card & statuses',56,533,25,ink,800)
    items.append(rect(56,576,536,128,WHITE,16,border,'Job card'))
    label(items,'Ceiling fan installation',76,599,22,ink,800)
    label(items,'Johar Town, Lahore  •  PKR 3,200',76,643,15,muted,500)
    for i,(caption,bg,fg) in enumerate((('Open','blue-50','blue-800'),('In progress','yellow-50','yellow-800'),('Completed','green-50','green-800'))):
        x=614+i*174
        items.append(rect(x,579,154,33,palette[bg],17,name=caption+' badge'))
        label(items,caption,x+12,586,14,palette[fg],700)
    label(items,'Spacing  4  /  8  /  12  /  16  /  24  /  32',614,652,16,green,700)

    icons = artboard('brand-icons','Icon library','Project Lucide icons for navigation, marketplace activity and account controls.')
    items = icons['items']
    icon_values=json.loads(subprocess.check_output(['node',str(root/'figma-handoff/source/brand-icons.cjs')],text=True))
    for i,(name, svg) in enumerate(icon_values.items()):
        x=56+(i%6)*184
        y=177+(i//6)*131
        items.append(rect(x,y,164,104,WHITE,14,border,'Icon tile'))
        with fitz.open('svg',svg.encode()) as source_icon:
            pdf=runtime/'icon.pdf'
            pdf.write_bytes(source_icon.convert_to_pdf())
        for draw in from_pdf(pdf,(36,36)):
            draw['commands']=[(verb,*[(px+x+16,py+y+13) for px,py in points]) for verb,*points in draw['commands']]
            draw['name']=name
            items.append(draw)
        label(items,re.sub(r'(?<!^)(?=[A-Z])',' ',name),x+15,y+57,14,ink,600)

    return [identities,swatches,controls,icons]
