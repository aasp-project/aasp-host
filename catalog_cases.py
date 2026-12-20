import tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import delivery as k

class Guards(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.d=k.Deployment(Path(t.name),'independent')
    def test_version(self):
        with self.assertRaisesRegex(ValueError,'UNKNOWN_VERSION'):
            k.resolve('todo','1.0.0','dsh')
    def test_policy(self):
        original=k.resolve
        def altered(name,v,host):
            files,doc=original(name,v,host)
            if v==k.CAT['apps'][name]['releases'][-1]['version']:doc['permissions'].append('new-grant')
            return files,doc
        with patch.object(k,'resolve',altered),patch.object(k,'dependencies'),self.assertRaisesRegex(ValueError,'POLICY_CHANGED'):
            self.d.change('install',latest=True)
        self.assertFalse(self.d.pointer.exists())
    def test_host(self):
        self.d.pointer.write_text('{"host":"dsh"}')
        with self.assertRaisesRegex(ValueError,'HOST_MISMATCH'):self.d.state()
    def test_catalog(self):
        self.d.pointer.write_text(k.json.dumps(dict(host='independent',generation='a'*32,catalog='wrong')))
        with self.assertRaisesRegex(ValueError,'CATALOG_CHANGED'):self.d.state()
    def test_engine(self):
        with patch.dict(k.CAT['hosts'],dsh='0.2.0'),self.assertRaisesRegex(ValueError,'WRONG_ENGINE'):
            k.resolve('todo',k.CAT['apps']['todo']['base'],'dsh')
    def test_binding(self):
        row=k.CAT['apps']['todo']
        with patch.dict(row['bindings']['independent'],sha256='bad'),self.assertRaisesRegex(ValueError,'DIGEST_MISMATCH'):
            k.resolve('todo',row['base'],'independent')
    def test_escape(self):
        b=k.io.BytesIO()
        with k.zipfile.ZipFile(b,'w') as z:z.writestr('../outside','invalid')
        with patch.object(k,'verified',return_value=b.getvalue()),self.assertRaisesRegex(ValueError,'INVALID_MEMBER'):
            k.unpack(dict(path='test',sha256='unused'))
    def test_common(self):
        for name,row in k.CAT['apps'].items():
            for release in row['releases']:
                shared=k.unpack(release)
                del shared['delivery.json']
                for host in k.CAT['hosts']:
                    files,doc=k.resolve(name,release['version'],host)
                    for f,b in shared.items():self.assertEqual(files[f],b)
class Recovery(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        d=self.d=k.Deployment(temp.name,'independent')
        d.data.mkdir()
        self.host=d.data/'host.json'
        self.host.write_text(k.json.dumps(dict(schema=1,rev=2,
            spaces=[dict(id='main',name='Personal',archived=False)],
            apps={'todo':dict(space='main',installed=True,enabled=True,model=True,binding='prior',components=False)})))
        self.before=self.host.read_bytes()
        gen='b'*32
        (d.home/gen).mkdir()
        d.pointer.write_text(k.json.dumps(dict(host=d.host,generation=gen,previous={},
            versions={'todo':k.CAT['apps']['todo']['releases'][-1]['version']},
            catalog=k.digest((k.BASE/'catalog.json').read_bytes()))))
        self.initial=d.pointer.read_bytes()
    def interrupt(self,point):
        code="""
import delivery as d,sys,os
dep=d.Deployment(sys.argv[1],'independent')
d.dependencies=lambda host:None
replace=os.replace
def crash(src,dst):
    if dst==dep.pointer and sys.argv[2]=='before':os._exit(71)
    replace(src,dst)
    if dst.name==sys.argv[2]:os._exit(71)
os.replace=crash
dep.change('remove')
"""
        r=k.sp.run([k.sys.executable,'-B','-c',code,str(self.d.home),point],cwd=k.BASE)
        self.assertEqual(r.returncode,71)
    def recovered(self):
        for _ in range(2):
            with self.d.locked():
                self.assertEqual(self.d.state()['versions'],{})
                state=k.json.loads(self.host.read_bytes())
                self.assertEqual(state['rev'],3)
                a=state['apps']['todo']
                self.assertFalse(a['model'] or a['installed'] or a['binding'])
    def test_before_commit(self):
        self.interrupt('before')
        with self.d.locked():
            self.assertEqual(self.initial,self.d.pointer.read_bytes())
            self.assertEqual(self.before,self.host.read_bytes())
    def test_after_commit(self):
        self.interrupt('current.json')
        with self.assertRaisesRegex(ValueError,'POLICY_RECOVERY_REQUIRED'):self.d.check()
        self.recovered()
    def test_after_revocation(self):
        self.interrupt('host.json')
        self.recovered()
    def test_conflict(self):
        self.interrupt('current.json')
        self.host.write_bytes(self.before+b' ')
        with self.assertRaisesRegex(ValueError,'POLICY_RECOVERY_REQUIRED'):
            with self.d.locked():self.fail()
        self.assertEqual(self.host.read_bytes(),self.before+b' ')
        self.host.write_bytes(self.before)
        self.recovered()
    def test_obstructed_replace(self):
        self.interrupt('current.json')
        with patch.object(k.os,'replace',side_effect=OSError('full')),self.assertRaisesRegex(ValueError,'POLICY_RECOVERY_REQUIRED'):
            with self.d.locked():self.fail()
        self.recovered()
    def test_failed_commit(self):
        with patch.object(k,'dependencies'),patch.object(k.os,'replace',side_effect=OSError('full')),self.assertRaises(OSError):
            self.d.change('remove')
        self.assertEqual(self.initial,self.d.pointer.read_bytes())
        self.assertEqual(self.before,self.host.read_bytes())
    def test_invalid_state(self):
        self.host.write_text('{}')
        with patch.object(k,'dependencies'),self.assertRaisesRegex(ValueError,'INVALID_WORKSPACE_STATE'):
            self.d.change('remove')
        self.assertEqual(self.initial,self.d.pointer.read_bytes())
    def test_corrupt_candidate(self):
        self.interrupt('current.json')
        folder=self.d.home/self.d.state()['generation']
        (folder/'policy.next').write_text('{}')
        with self.assertRaisesRegex(ValueError,'POLICY_RECOVERY_REQUIRED'):
            with self.d.locked():self.fail()
        self.assertEqual(self.before,self.host.read_bytes())

