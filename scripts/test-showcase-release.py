import importlib.util
import json
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('showcase_release', Path(__file__).with_name('prepare-showcase-release.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ShowcaseReleaseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='ha3d-showcase-test-')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.site = self.root / 'site'
        self.product = self.site / 'dist/product'
        self.product.mkdir(parents=True)
        self.frontend = self.root / 'web'
        self.manifest = self.root / 'release-manifest.json'
        self.commit = '1' * 40
        self.package = '0.1.5-custom.48-beta.15'
        self.version = '0.1.5.48.16'
        self.csp = '<meta http-equiv="Content-Security-Policy" content="connect-src \'self\'">'

    def fixture(self):
        package = self.root / module.PACKAGE
        package.parent.mkdir(parents=True)
        module.write_json(package, {'version': self.package})
        module.write_json(self.manifest, {'version': self.package})
        for name in ['LICENSE', 'NOTICE.md']:
            (self.root / name).write_text('fixture', encoding='utf-8')
        (self.product / 'index.html').write_text('<head>' + self.csp + '</head>', encoding='utf-8')
        (self.product / 'snapshot.json').write_bytes(b'{"synthetic":true}')
        module.write_json(self.product / 'capture-manifest.json', {
            'demoRevision': 20, 'privacyChecks': {'synthetic': True},
            'status': 'accepted', 'validation': ['previous build'],
        })
        for name in ['demo-adapter.js', 'demo-scenes.js', 'demo-simulation.js']:
            (self.product / name).write_text('// ' + name, encoding='utf-8')
        (self.frontend / 'assets').mkdir(parents=True)
        for name in ['index', 'plan2d']:
            js = 'assets/' + name + '.js'
            (self.frontend / js).write_text('export {};', encoding='utf-8')
            html = f'<head><script type="module" crossorigin src="./{js}"></script></head>'
            (self.frontend / (name + '.html')).write_text(html, encoding='utf-8')
        self.notes = '## ' + self.version + ' · Beta 15 预发布\n'

    def prepare(self):
        def git_read(command, **kwargs):
            if command[1] == 'rev-parse':
                return self.commit
            self.assertEqual(command[1], 'show')
            return {
                self.commit + ':' + module.PACKAGE: json.dumps({'version': self.package}),
                self.commit + ':jmglink-ha-3d-home/config.yaml': 'version: ' + self.version,
                self.commit + ':distribution/RELEASE_NOTES.md': self.notes,
            }[command[2]]

        def fake_archive(command, **kwargs):
            self.assertEqual(command[1], 'archive')
            self.assertEqual(command[-1], self.commit)
            Path(command[-2]).write_bytes(b'fixture source archive')

        with patch.object(module, 'ROOT', self.root), \
                patch.object(module.subprocess, 'check_output', side_effect=git_read), \
                patch.object(module.subprocess, 'run', side_effect=fake_archive):
            module.prepare(self.site, self.frontend, self.manifest, 'HEAD')

    def test_prepare_two_pages_versions_and_hashes(self):
        self.fixture()
        snapshot = module.digest(self.product / 'snapshot.json')
        self.prepare()
        info = json.loads((self.site / 'dist/release-info.json').read_text(encoding='utf-8'))
        capture = json.loads((self.product / 'capture-manifest.json').read_text(encoding='utf-8'))
        self.assertEqual(info['version'], self.version)
        self.assertTrue(info['releaseUrl'].endswith('/v' + self.version))
        self.assertEqual(info['packageVersion'], self.package)
        self.assertEqual(info['channel'], 'prerelease')
        self.assertEqual(capture['appVersion'], self.package)
        self.assertEqual(capture['sourceCommit'], self.commit)
        self.assertEqual(capture['demoRevision'], 21)
        self.assertEqual(capture['status'], 'prepared')
        self.assertEqual(capture['validation'], [])
        self.assertEqual(capture['privacyChecks'], {'synthetic': True})
        self.assertEqual(capture['frontendEntrypoints'], ['assets/index.js', 'assets/plan2d.js'])
        self.assertEqual(capture['frontendFiles'], 2)
        self.assertEqual(capture['frontendHashes']['assets/plan2d.js'], module.digest(self.product / 'assets/plan2d.js'))
        self.assertEqual(capture['snapshotSha256'], snapshot)
        self.assertEqual(info['demoSnapshotSha256'], snapshot)
        self.assertEqual(module.digest(self.product / 'snapshot.json'), snapshot)
        home = (self.product / 'index.html').read_text(encoding='utf-8')
        plan = (self.product / 'plan2d.html').read_text(encoding='utf-8')
        self.assertTrue(home.startswith('<head>' + self.csp))
        self.assertTrue(plan.startswith('<head>' + self.csp))
        self.assertNotIn('demo-adapter.js', plan)
        self.assertLess(home.index('demo-simulation.js'), home.index('demo-scenes.js'))
        self.assertLess(home.index('demo-scenes.js'), home.index('demo-adapter.js'))
        self.assertLess(home.index('demo-adapter.js'), home.index('assets/index.js'))
        for name in ['index.html', 'plan2d.html', 'demo-adapter.js', 'demo-scenes.js', 'demo-simulation.js']:
            self.assertEqual(capture['demoAdapterHashes'][name], module.digest(self.product / name))
        self.assertEqual(capture['demoScenesSha256'], module.digest(self.product / 'demo-scenes.js'))

    def test_public_channel_uses_selected_release_heading(self):
        self.fixture()
        self.notes = '## ' + self.version + '0 预发布\n## ' + self.version + ' 正式版\n上一版为预发布'
        self.prepare()
        info = json.loads((self.site / 'dist/release-info.json').read_text(encoding='utf-8'))
        self.assertEqual(info['channel'], 'stable')

    def test_missing_page_or_adapter_rejected_before_copying(self):
        self.fixture()
        for path in [self.frontend / 'plan2d.html', self.product / 'demo-scenes.js', self.frontend / 'assets/plan2d.js']:
            with self.subTest(path=path):
                original = path.read_bytes()
                path.unlink()
                with self.assertRaises(ValueError):
                    self.prepare()
                self.assertFalse((self.product / 'assets').exists())
                path.write_bytes(original)

    def test_wrong_version_or_missing_csp_rejected_before_copying(self):
        self.fixture()
        module.write_json(self.manifest, {'version': 'older'})
        with self.assertRaisesRegex(ValueError, 'artifact version'):
            self.prepare()
        module.write_json(self.manifest, {'version': self.package})
        (self.product / 'index.html').write_text('<head></head>', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'CSP'):
            self.prepare()
        self.assertFalse((self.product / 'assets').exists())

    def test_pack_has_explicit_roots_version_and_no_source_private_worktree(self):
        for name in ['Dockerfile', 'compose.yaml', '.dockerignore']:
            (self.site / name).write_text('fixture', encoding='utf-8')
        (self.site / 'docker').mkdir()
        module.write_json(self.site / 'dist/release-info.json', {'version': self.version, 'status': 'prepared'})
        (self.site / 'private.txt').write_text('must not package', encoding='utf-8')
        archive = self.root / 'showcase.tar.gz'
        module.pack(self.site, archive, published=True)
        with tarfile.open(archive) as bundle:
            self.assertNotIn('private.txt', bundle.getnames())
            self.assertEqual(json.load(bundle.extractfile('dist/release-info.json'))['status'], 'published')
        self.assertFalse(archive.with_suffix('.gz.tmp').exists())

    def test_archive_inside_source_tree_is_rejected(self):
        with self.assertRaisesRegex(ValueError, 'outside'):
            module.pack(self.root, self.root / 'self.tar.gz')


if __name__ == '__main__':
    unittest.main()
