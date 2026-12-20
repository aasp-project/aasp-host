from pathlib import Path
import sys,tempfile,shutil,json,zipfile,copy
sys.path.insert(0,str(Path(__file__).resolve().parent))
import delivery as d
from unittest.mock import patch
def trial(host):
    with tempfile.TemporaryDirectory() as t:
        base=Path(t)/'kit'
        shutil.copytree(d.BASE,base)
        cat=copy.deepcopy(d.CAT)
        row=cat['apps']['todo']
        release=row['releases'][-1]
        raw=d.unpack(release)
        with patch.object(d,'BASE',base),patch.object(d,'CAT',cat):
            for case,want in [('control','activated'),('projection','WRONG_BINDING'),('missing','WRONG_BINDING'),('restart','RETENTION_REVIEW'),('remove','RETENTION_REVIEW'),('grant','POLICY_CHANGED'),('reorder','activated'),('reader','UNSUPPORTED_PAYLOAD'),('writer','UNSUPPORTED_PAYLOAD')]:
                m=json.loads(raw['manifest.json'])
                meta=json.loads(raw['delivery.json'])
                if case=='projection':m['application']['projections'].append('extra')
                if case=='missing':m['application']['projections'].pop()
                if case=='restart':m['lifecycle']['restart']='reset'
                if case=='remove':m['lifecycle']['uninstall']='Erase all records'
                if case=='grant':m['permissions'].append('new.grant')
                if case=='reorder':m['permissions'].reverse()
                if case in ('reader','writer'):meta[case+'Format']=2
                data=raw.copy()
                data['manifest.json']=json.dumps(m).encode()
                meta['files']['manifest.json']=d.digest(data['manifest.json'])
                data['delivery.json']=json.dumps(meta).encode()
                z=base/release['path']
                with zipfile.ZipFile(z,'w') as f:
                    for k,v in data.items():f.writestr(k,v)
                release['sha256']=d.digest(z.read_bytes())
                (base/'catalog.json').write_text(json.dumps(cat))
                dp=d.Deployment(Path(t)/case,host)
                dp.change('install',['todo'],latest=False)
                before=dp.pointer.read_bytes()
                record=dp.data/'aasp-todo/offline'/('0'*64+'.json')
                record.parent.mkdir(parents=True,exist_ok=True)
                content=b'{"format":1,"appId":"todo","items":{"tasks":[],"plans":[]},"history":[],"messages":[]}'
                record.write_bytes(content)
                try:dp.change('upgrade',['todo'])
                except ValueError as e:
                    assert dp.pointer.read_bytes()==before
                    observed=str(e)
                else:
                    assert dp.state()['versions']['todo']==release['version']
                    observed='activated'
                assert observed==want,(case,observed,want)
                assert record.read_bytes()==content
                dp.check()
                print(host,case,observed,flush=True)
trial(sys.argv[1])
