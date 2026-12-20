"""Synthetic fixture only. Each destination starts empty."""
from delivery import *
def trip(root):
    source=None
    for step,host in [('initial','independent'),('upgrade','dsh'),('rollback','independent')]:
        d=Deployment(root/step,host)
        d.change('install',latest=False)
        if step!='initial':d.change('upgrade')
        if step=='rollback':d.change('rollback')
        with d.locked():
            folder=d.check()
            name='research-workspace'
            app=installed(host,folder,name,resolve(name,d.state()['versions'][name],host)[0])
            log=d.home/'boot.log'
            env={**os.environ,'AASP_HOME':str(d.data),'APP':str(app),'STEP':step,'BOOT':str(log),'LIVE':'0','LATEST':'0'}
            env.pop('SYNTHETIC_FROM',None)
            if source:env['SYNTHETIC_FROM']=str(source)
            with boot(host,folder,d.data,34946,log):
                sp.run(['node',str(BASE/'check.mjs')],env=env,check=True,timeout=120)
            require(' stream ' not in log.read_text(),'UNEXPECTED_STREAM')
            print('PASS',host,step)
            source=d.home
if __name__=='__main__':
    os.umask(0o077)
    with tempfile.TemporaryDirectory() as temp:trip(Path(temp))
