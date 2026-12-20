"""Pure archive tests in source trees. Assembled kits also exercise the catalog."""
import io,sys,unittest,zipfile
from pathlib import Path
from archive_guard import members

class Archives(unittest.TestCase):
    def archive(self,name,data=b'ok'):
        stream=io.BytesIO()
        with zipfile.ZipFile(stream,'w',zipfile.ZIP_DEFLATED) as z:z.writestr(name,data)
        return stream.getvalue()
    def test_nested(self):
        self.assertEqual(members(self.archive('app/index.js')),{'app/index.js':b'ok'})
    def test_unsafe(self):
        for name in ('../task','/task','a//b','a/./b','a/../b',r'a\b'):
            with self.subTest(name=name),self.assertRaisesRegex(ValueError,'INVALID_MEMBER'):
                members(self.archive(name))
    def test_truncated(self):
        with self.assertRaises(zipfile.BadZipFile):members(self.archive('task')[:-22])
    def test_limit(self):
        with self.assertRaisesRegex(ValueError,'SIZE_LIMIT'):
            members(self.archive('task',b'x'*(8*1024*1024+1)))

assembled=Path(__file__).with_name('catalog.json').is_file()
if '--assembled' in sys.argv:
    sys.argv.remove('--assembled')
    if not assembled:raise SystemExit('ASSEMBLED_CATALOG_REQUIRED')
if assembled:
    from catalog_cases import Guards,Recovery
if __name__=='__main__':
    print('Assembled catalog and archive checks' if assembled else 'Source archive checks only')
    unittest.main()
