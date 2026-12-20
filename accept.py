import delivery as kit
from delivery import *
from unittest.mock import patch

def rejected(fn,code):
    try:fn()
    except ValueError as e:
        if code not in str(e):raise
        print('PASS reject',code)
    else:raise AssertionError(code)

def run(host,home,live,latest=False):
    require(not live or latest,'LIVE_REQUIRES_LATEST')
    d=Deployment(home,host)
    port=(34942 if host=='independent' else 34943)+(6 if latest else 2 if live else 0)
    def snapshot():
        return {str(p.relative_to(d.data)):digest(p.read_bytes()) for p in d.data.rglob('*') if p.is_file()}
    def change(op,*apps):
        before=snapshot()
        state=d.change(op,apps,latest=latest)
        assert snapshot()==before
        print('PASS',op,state['versions'],len(before),'files unchanged')
    def probe(step):
        with d.locked():
            folder=d.check()
            name='research-workspace'
            app=installed(host,folder,name,resolve(name,d.state()['versions'][name],host)[0])
            log=home/'boot.log'
            with boot(host,folder,d.data,port,log,live):
                rejected(lambda:d.change('upgrade'),'PROFILE_BUSY')
                sp.run(['node',str(BASE/'check.mjs')],env={**os.environ,'AASP_HOME':str(d.data),'APP':str(app),'LATEST':str(int(latest and step=='initial')),'STEP':step,'BOOT':str(log),'LIVE':str(int(bool(live)))},check=True,timeout=420)
            streams=[s for s in log.read_text().splitlines() if re.search('AASP (Todo|Research) stream',s)]
            for a,n in [('Todo',7),('Research',1)]:
                count=sum(f'AASP {a} stream ' in s and s.endswith(f' 200 tools {n}') for s in streams)
                if live and step=='initial':assert count>=2,(a,count)
                else:assert not streams
                print(step,a,'streams',count)
    change('install')
    if latest:
        rejected(lambda:d.change('upgrade'),'NO_CHANGE')
        probe('initial')
        print('PASS latest',host)
        return
    probe('initial')
    prior=d.pointer.read_bytes()
    before=snapshot()
    with patch.dict(CAT['apps']['todo']['releases'][-1],sha256='0'*64):
        rejected(lambda:d.change('upgrade'),'DIGEST_MISMATCH')
    path=next(d.data.glob('research-accounts/*/workspace.json'))
    b=path.read_bytes()
    try:
        path.write_text('{"format":2}')
        rejected(lambda:d.change('upgrade'),'UNSUPPORTED_DATA')
    finally:path.write_bytes(b)
    def broken(host,folder,versions):
        materialize(host,folder,versions)
        dest=installed(host,folder,'todo',resolve('todo',versions['todo'],host)[0])
        (dest/'web/todo.js').write_text('/* simulated corruption */')
    with patch.object(kit,'materialize',broken):
        rejected(lambda:d.change('upgrade'),'ASSET_MISMATCH')
    assert prior==d.pointer.read_bytes() and before==snapshot()
    probe('failed')
    change('upgrade')
    probe('upgrade')
    change('rollback')
    probe('rollback')
    change('remove','todo')
    change('remove')
    rejected(d.check,'NO_APPLICATIONS')
    change('install')
    probe('reinstall')
    print('PASS complete',host,'live' if live else 'offline')

if __name__=='__main__':
    os.environ.pop("SYNTHETIC_FROM",None)
    os.umask(0o077)
    p=argparse.ArgumentParser()
    p.add_argument('host',choices=['independent','dsh'])
    p.add_argument('--live',type=Path)
    p.add_argument('--latest',action='store_true')
    a=p.parse_args()
    if not CAT.get('compatibilityTests'):
        require(not a.live or a.latest,'LIVE_REQUIRES_LATEST')
        a.latest=True
    with tempfile.TemporaryDirectory() as temp:run(a.host,Path(temp),a.live.resolve() if a.live else None,a.latest)
