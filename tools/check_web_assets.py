#!/usr/bin/env python3
"""Check static asset references, Linux-safe filename casing and optional HTTP delivery.

Usage: python tools/check_web_assets.py [--url http://127.0.0.1:5173/]
Checks JSON manifests and literal paths in HTML/JS. Dynamic paths and browser
WebGL/runtime errors require separate testing; a passing scan is not an FPS test.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / 'web/public'


def collect_references():
    references = set()
    def visit(value):
        if isinstance(value, dict):
            for child in value.values(): visit(child)
        elif isinstance(value, list):
            for child in value: visit(child)
        elif isinstance(value, str) and value.lstrip('/').startswith('assets/'):
            references.add(value.lstrip('/'))
    for path in PUBLIC.rglob('*.json'):
        visit(json.loads(path.read_text(encoding='utf-8')))
    for path in [ROOT / 'web/index.html', *(ROOT / 'web/src').rglob('*.js')]:
        for match in re.finditer(r'''["'](/?assets/[^"'`$\s]+)["']''', path.read_text(encoding='utf-8')):
            references.add(match[1].lstrip('/'))
    # Some loader calls use an asset directory as a URL base, not as a file.
    return sorted(ref for ref in references if not (PUBLIC / ref).is_dir())


def check_references(references, url=None):
    errors, directories = [], {}
    for ref in references:
        current = PUBLIC
        if '..' in Path(ref).parts:
            errors.append(dict(path=ref, error='Asset path traverses outside its directory'))
            continue
        for component in Path(ref).parts:
            if current not in directories:
                directories[current] = {p.name for p in current.iterdir()} if current.is_dir() else set()
            if component not in directories[current]:
                errors.append(dict(path=ref, error=f'Missing or case-mismatched component: {component}'))
                break
            current /= component
    if url:
        def check_http(ref):
            try:
                request = urllib.request.Request(url.rstrip('/') + '/' + urllib.parse.quote(ref, safe='/'), method='HEAD')
                with urllib.request.urlopen(request, timeout=10) as response:
                    if response.status != 200 or 'text/html' in response.headers.get('Content-Type', ''):
                        return dict(path=ref, error=f"HTTP {response.status}, {response.headers.get('Content-Type')}")
                    if int(response.headers.get('Content-Length', -1)) != (PUBLIC / ref).stat().st_size:
                        return dict(path=ref, error='HTTP size differs from built source asset')
            except Exception as error:
                return dict(path=ref, error=str(error))
        if not errors:
            with ThreadPoolExecutor(max_workers=8) as pool:
                errors.extend(error for error in pool.map(check_http, references) if error)
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', help='Optional running dev/preview server URL')
    args = parser.parse_args()
    references = collect_references()
    errors = check_references(references, args.url)
    print(json.dumps(dict(checked_files=len(references), exact_case=True, http=bool(args.url), errors=errors), indent=2))
    raise SystemExit(bool(errors))


if __name__ == '__main__':
    main()
