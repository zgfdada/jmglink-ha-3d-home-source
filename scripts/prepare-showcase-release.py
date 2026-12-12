"""Update the authorized local showcase from a same-version built frontend.
Never reads HA or the running home instance. Existing sanitized demo data stays intact.
"""
import argparse
import datetime
import hashlib
import json
import re
import shutil
import subprocess
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = 'jmglink-ha-3d-home/source/package.json'
ADAPTERS = ('demo-simulation.js', 'demo-scenes.js', 'demo-adapter.js')
PAGES = ('index.html', 'plan2d.html')


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def release_versions(ref, manifest):
    def git(*args):
        return subprocess.check_output(['git', *args], cwd=ROOT, text=True, encoding='utf-8').strip()

    commit = git('rev-parse', '--verify', ref + '^{commit}')
    package_version = json.loads(git('show', commit + ':' + PACKAGE))['version']
    if json.loads((ROOT / PACKAGE).read_text(encoding='utf-8'))['version'] != package_version:
        raise ValueError('Corresponding source ref version differs')
    if json.loads(manifest.read_text(encoding='utf-8')).get('version') != package_version:
        raise ValueError('Frontend artifact version differs')
    config = git('show', commit + ':jmglink-ha-3d-home/config.yaml')
    match = re.search(r'^version:\s*(\S+)\s*$', config, re.M)
    if not match:
        raise ValueError('Missing Add-on version')
    version = match[1]
    notes = git('show', commit + ':distribution/RELEASE_NOTES.md')
    heading = re.search(r'^## ' + re.escape(version) + r'(?=\s|$)[^\n]*', notes, re.M)
    if not heading:
        raise ValueError('Missing public release notes for ' + version)
    channel = 'prerelease' if '预发布' in heading[0] else 'stable'
    return commit, package_version, version, channel


def showcase_pages(product, frontend):
    old_index = (product / 'index.html').read_text(encoding='utf-8')
    csp = re.search(r'<meta http-equiv="Content-Security-Policy"[^>]+>', old_index)
    if not csp:
        raise ValueError('Existing network isolation CSP missing')
    for name in ADAPTERS:
        if not (product / name).is_file():
            raise ValueError('Missing demo adapter: ' + name)
    scripts = ''.join(f'<script src="./{name}"></script>' for name in ADAPTERS)
    pages, entries = {}, []
    for name in PAGES:
        if not (frontend / name).is_file():
            raise ValueError('Missing built frontend page: ' + name)
        html = (frontend / name).read_text(encoding='utf-8')
        modules = re.findall(r'<script\b[^>]*\bsrc=["\'](?:\./)?(assets/[^"\']+\.js)["\']', html)
        if '<head>' not in html or not modules or any(not (frontend / js).is_file() for js in modules):
            raise ValueError('Invalid built frontend entry: ' + name)
        # 2D 子页通过父页消息获取数据，不能再次初始化模拟器或重复读取快照。
        extra = csp[0] + (scripts if name == 'index.html' else '')
        pages[name] = html.replace('<head>', '<head>' + extra, 1)
        entries.extend(modules)
    return pages, entries


def prepare(showcase, frontend, manifest, ref):
    product = showcase / 'dist/product'
    commit, package_version, version, channel = release_versions(ref, manifest)
    snapshot = product / 'snapshot.json'
    before = digest(snapshot)
    capture_path = product / 'capture-manifest.json'
    capture = json.loads(capture_path.read_text(encoding='utf-8'))
    pages, entries = showcase_pages(product, frontend)
    for directory in ['assets', 'vendor', 'agent-skills']:
        target = product / directory
        if target.resolve() != product.resolve() / directory:
            raise ValueError('Unsafe destination')
        if (frontend / directory).is_dir():
            if target.exists():
                shutil.rmtree(target)
            shutil.copytree(frontend / directory, target)
    worker = frontend / 'api/motion-runtime-worker.js'
    if worker.is_file():
        (product / 'api').mkdir(exist_ok=True)
        shutil.copy2(worker, product / 'api' / worker.name)
    for name, html in pages.items():
        (product / name).write_text(html, encoding='utf-8')
    for name in ['LICENSE', 'NOTICE.md']:
        shutil.copy2(ROOT / name, product / name)
    source = product / 'frontend-source.zip'
    subprocess.run(['git', 'archive', '--format=zip', '--prefix=3dhome-source/',
                    '--output', str(source), commit], cwd=ROOT, check=True)
    hashes = {
        path.relative_to(product).as_posix(): digest(path)
        for folder in ['assets', 'vendor', 'agent-skills', 'api']
        for path in sorted((product / folder).rglob('*')) if path.is_file()
    }
    adapter_hashes = {name: digest(product / name) for name in (*PAGES, *ADAPTERS)}
    if digest(snapshot) != before:
        raise ValueError('Demo data changed')
    capture.update({
        'appVersion': package_version, 'sourceCommit': commit,
        'frontendUpdatedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
        'frontendHashes': hashes, 'frontendFiles': len(hashes), 'frontendEntrypoints': entries,
        'frontendSourceSha256': digest(source), 'releaseManifestSha256': digest(manifest),
        'demoRevision': capture.get('demoRevision', 6) + 1, 'snapshotSha256': before,
        'demoAdapterHashes': adapter_hashes, 'demoAdapterSha256': adapter_hashes['demo-adapter.js'],
        'demoSimulationSha256': adapter_hashes['demo-simulation.js'],
        'demoScenesSha256': adapter_hashes['demo-scenes.js'],
        'status': 'prepared', 'validation': [],
    })
    write_json(capture_path, capture)
    info = {
        'version': version, 'packageVersion': package_version, 'channel': channel,
        'sourceCommit': commit, 'preparedAt': capture['frontendUpdatedAt'],
        'releaseUrl': 'https://github.com/zgfdada/jmglink-ha-3d-home-custom/releases/tag/v' + version,
        'demoSnapshotSha256': before, 'frontendSourceSha256': capture['frontendSourceSha256'],
        'status': 'prepared',
    }
    write_json(showcase / 'dist/release-info.json', info)
    print(json.dumps({'version': version, 'packageVersion': package_version, 'sourceCommit': commit,
                      'frontendFiles': len(hashes), 'demoSnapshotUnchanged': True}))


def pack(showcase,archive,published=False):
 if archive.is_relative_to(showcase.resolve()):raise ValueError('Archive must be outside its input tree')
 info_path=showcase/'dist/release-info.json';info=json.loads(info_path.read_text(encoding='utf-8'))
 if published:info['status']='published';info_path.write_text(json.dumps(info,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
 temporary=archive.with_suffix(archive.suffix+'.tmp')
 roots=['Dockerfile','compose.yaml','.dockerignore','docker','dist']
 for name in roots:
  if not(showcase/name).exists():raise ValueError('Missing package root: '+name)
 for name in roots:
  for path in [showcase/name,*((showcase/name).rglob('*')if(showcase/name).is_dir()else[])]:
   if path.is_symlink():raise ValueError('Symlinks are not release input')
 try:
  with tarfile.open(temporary,'w:gz')as bundle:
   for name in roots:bundle.add(showcase/name,arcname=name)
  temporary.replace(archive)
 finally:temporary.unlink(missing_ok=True)
 print(json.dumps({'archive':str(archive),'bytes':archive.stat().st_size,'sha256':digest(archive),'version':info['version'],'status':info['status']}))
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('--showcase',type=Path,required=True);parser.add_argument('--frontend',type=Path);parser.add_argument('--manifest',type=Path);parser.add_argument('--ref',default='HEAD');parser.add_argument('--archive',type=Path);parser.add_argument('--published',action='store_true');args=parser.parse_args()
 if args.frontend:
  if not args.manifest:parser.error('--manifest is required with --frontend')
  prepare(args.showcase.resolve(),args.frontend.resolve(),args.manifest.resolve(),args.ref)
 if args.archive:pack(args.showcase.resolve(),args.archive.resolve(),args.published)
