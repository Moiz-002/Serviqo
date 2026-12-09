"""Verify archive integrity, machine-editable layers, and Sketch schemas."""

from collections import Counter
import json
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

from fastjsonschema import JsonSchemaException, compile as compile_schema

from build import OUTPUT, RUNTIME


def check_design(path, schemas, layers):
    counts = Counter()
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        def read(name, schema=None):
            value = json.loads(archive.read(name))
            if schema:
                validate(name, value, schemas[schema])
            return value

        def validate(name, value, schema):
            try:
                schema(value)
            except JsonSchemaException as error:
                raise ValueError(f'{path.name}/{name}: {error.message}') from error

        children_for = {'page': {'artboard'}, 'artboard': {'shapeGroup','shapePath','text','bitmap'},
                        'shapeGroup': {'shapePath'}}

        def check_layer(node):
            kind = node['_class']
            children = node.get('layers')
            clone = {**node, 'layers': []} if children is not None else node
            validate(node['name'], clone, layers[kind])
            if children is not None:
                for child in children:
                    assert child['_class'] in children_for[kind]
                    check_layer(child)

        meta = read('meta.json','meta')
        root = read('document.json','document')
        read('user.json','user')
        for page_ref in root['pages']:
            name = page_ref['_ref']+'.json'
            page = read(name)
            check_layer(page)
            entries = meta['pagesAndArtboards'][page['do_objectID']]['artboards']
            for artboard in page['layers']:
                assert artboard['_class']=='artboard' and artboard['do_objectID'] in entries
                counts['artboards'] += 1
                classes = Counter(layer['_class'] for layer in artboard['layers'])
                assert classes['shapePath'] or classes['shapeGroup']
                if artboard['name'].lower() != 'splash':
                    assert classes['text']>0, artboard['name']
                counts.update(classes)
                for layer in artboard['layers']:
                    if layer['_class']=='bitmap':
                        assert archive.getinfo(layer['image']['_ref']).file_size>0
    return counts


def main():
    schema_path = RUNTIME/'schema/node_modules/@sketch-hq/sketch-file-format/dist'
    schemas = {}
    for key in ('meta','document','user'):
        data = json.loads((schema_path/(key+'.schema.json')).read_text(encoding='utf-8'))
        schemas[key] = compile_schema(data)
    page = json.loads((schema_path/'page.schema.json').read_text(encoding='utf-8'))
    layers = {'page': compile_schema(page)}
    for kind in ('artboard','shapeGroup','shapePath','text','bitmap'):
        schema = {'$schema': page['$schema'], 'definitions': page['definitions'],
                  '$ref': '#/definitions/'+kind[0].upper()+kind[1:]}
        layers[kind] = compile_schema(schema)
    stage = OUTPUT/'Serviqo Figma Handoff'
    counts = []
    for path in sorted((stage/'Import into Figma').glob('*.sketch')):
        total = check_design(path,schemas,layers)
        counts.append(total['artboards'])
        print(f'{path.name}: {dict(total)}',flush=True)
    assert len(counts)==4
    svgs = list((stage/'Individual SVGs').rglob('*.svg'))
    assert len(svgs)==sum(counts)
    for path in svgs:
        ElementTree.parse(path)
    with ZipFile(OUTPUT/'Serviqo-Figma-Handoff.zip') as bundle:
        assert bundle.testzip() is None
        assert sum(n.endswith('.sketch') for n in bundle.namelist())==4
        assert sum(n.endswith('.svg') for n in bundle.namelist())==len(svgs)
        print(f'Outer ZIP verified: {len(bundle.namelist())} files and {sum(counts)} artboards.',flush=True)


if __name__ == '__main__':
    main()
