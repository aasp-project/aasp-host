"""Stopped-profile application delivery. The local catalog is a trusted input."""
from pathlib import Path
from contextlib import contextmanager
import argparse, fcntl, hashlib, http.client, io, json, os, re, shutil, socket
import subprocess as sp, sys, tarfile, tempfile, time, uuid, zipfile
from http.cookies import SimpleCookie
from urllib.parse import urlsplit

from archive_guard import members,require

BASE=Path(__file__).resolve().parent
CAT=json.loads((BASE/'catalog.json').read_text())
def digest(data):return hashlib.sha256(data).hexdigest()
def verified(path,expected):
    data=(BASE/path).read_bytes()
    require(digest(data)==expected,'DIGEST_MISMATCH '+path)
    return data

def unpack(desc):
    data=verified(desc['path'],desc['sha256'])
    return members(data)

def resolve(name,version,host):
    row=CAT['apps'][name]
    release=next((r for r in row['releases'] if r['version']==version),None)
    require(release,'UNKNOWN_VERSION')
    files=unpack(release)
    spec=json.loads(files.pop('delivery.json'))
    doc=json.loads(files['manifest.json'])
    require(spec==dict(format=1,app=name,version=version,snapshot=1,core='0.1.1-preview.5',applicationSDK='0.2.0-rc.6',clientSDK='0.2.0-rc.6',files={k:digest(v) for k,v in files.items()}),'UNSUPPORTED_PAYLOAD')
    require(doc['draft']==1 and doc['application']['id']==name and doc['application']['version']==version,'WRONG_IDENTITY')
    require(doc['agent']['defaultMode']=='offline' and doc['entry']['target']=='/aasp/'+name,'UNEXPECTED_POLICY')
    overlay=unpack(row['bindings'][host])
    require(not files.keys()&overlay.keys(),'BINDING_COLLISION')
    meta=json.loads(overlay['package.json'])
    if host=='dsh':
        require(meta['dsh']['app']==dict(id=name,projections=doc['application']['projections']),'WRONG_BINDING')
        require(meta['engines']['dsh']==CAT['hosts']['dsh'],'WRONG_ENGINE')
    # Compatibility fixtures use their own version. Current DSH packages have an independent release cycle.
    if host!='dsh' or version!=row['releases'][-1]['version']:
        meta['version']=version
    files.update(overlay)
    files['package.json']=json.dumps(meta,indent=2).encode()
    return files,doc

def dependencies(host):
    for path,sha in CAT['inputs'].items():verified(path,sha)
    for cmd in ['node','openssl','npm' if host=='independent' else 'dsh']:
        require(shutil.which(cmd),'MISSING '+cmd)
    v=sp.check_output(['node','-p','process.versions.node'],text=True).strip()
    require(tuple(map(int,v.split('.'))) >= (24,22,3),'NODE_VERSION')
    if host=='dsh':
        require(sp.check_output(['dsh','--version'],text=True).strip()==CAT['hosts']['dsh'],'DSH_VERSION')

def package(files,path):
    with tarfile.open(path,'w:gz') as t:
        for name,data in sorted(files.items()):
            info=tarfile.TarInfo('package/'+name)
            info.size=len(data);info.mode=0o644
            t.addfile(info,io.BytesIO(data))

def environment(folder,data,port):
    env={**os.environ,'DSH_HOME':str(folder/'profile'),'AASP_HOME':str(data),'PORT':str(port),'AASP_RESEARCH_MANAGED':'1'}
    for k in ['NODE_PATH','NODE_OPTIONS','AASP_MODEL_ENV','AASP_TODO_LIVE_ENV','AASP_RESEARCH_LIVE_ENV']:env.pop(k,None)
    return env

def command(host,port):
    return ['node','--no-global-search-paths','start.mjs'] if host=='independent' else ['dsh','--profile','web','--no-open','--host','127.0.0.1','--port',str(port)]

def materialize(host,folder,versions):
    env=environment(folder,folder/'scratch',0)
    def run(*args):
        r=sp.run(args,cwd=folder,env=env,capture_output=True,timeout=120)
        if r.returncode:
            (folder/'build.log').write_bytes(r.stderr)
            raise ValueError('BUILD_FAILED '+args[0]+(' (check DSH, pnpm, cached Zod 4.6.6 and build.log)' if args[0]=='dsh' else ''))
    if host=='independent':
        shutil.copytree(BASE/'runtime',folder,dirs_exist_ok=True)
        run('npm','ci','--offline','--ignore-scripts','--no-audit','--no-fund')
    else:
        (folder/'profile').mkdir()
        run('dsh','--profile','web','--dump-default-config')
        # Only this newly created, private AASP profile. Never edit a user's profile.
        patch=folder/'profile/profiles/web/cordis.patch.yml'
        original=patch.read_text()
        require(original.count('\n[]\n')==1,'UNEXPECTED_PROFILE_PATCH')
        patch.write_text(original.replace('\n[]\n','\n- id: session-projection-cache\n  disabled: true\n'))
        def add(p):run('dsh','plugin','--profile','web','add','file:'+str(p.resolve()))
        add(BASE/'bindings/aasp-dsh-host-0.1.0-preview.16.tgz')
    for name,version in versions.items():
        files,_=resolve(name,version,host)
        if host=='independent':
            dest=folder/'apps'/CAT['apps'][name]['folder']
            for k,data in files.items():
                (dest/k).parent.mkdir(parents=True,exist_ok=True)
                (dest/k).write_bytes(data)
        else:
            path=folder/(name+'.tgz')
            package(files,path)
            add(path)
            dest=folder/'profile/profiles/web/node_modules'/json.loads(files['package.json'])['name']
        for k,data in files.items():
            require((dest/k).read_bytes()==data,'INSTALL_MISMATCH '+k)
        expected=json.loads(files['manifest.json'])['application']
        probe=sp.run(['node',str(BASE/'projections.mjs'),str(dest),name],cwd=folder,
                     env=env,capture_output=True,timeout=30)
        require(probe.returncode==0,'PROJECTION_PROBE_FAILED')
        actual=json.loads(probe.stdout)
        require(actual==dict(id=name,projections=expected['projections']),'WRONG_BINDING')
    if host=='independent':
        (folder/'enrolled.json').write_text(json.dumps(list(versions)))
        run('node','seal.mjs')
    else:run('dsh','--profile','web','--dump-config')

@contextmanager
def boot(host,folder,data,port,log,live=None):
    env=environment(folder,data,port)
    if live and host=="independent":env["AASP_MODEL_ENV"]=str(live)
    elif live:env["AASP_TODO_LIVE_ENV"]=env["AASP_RESEARCH_LIVE_ENV"]=str(live)
    with log.open('wb') as out:
        proc=sp.Popen(command(host,port),cwd=folder,env=env,stdout=out,stderr=out,start_new_session=True)
        try:
            for _ in range(400):
                require(proc.poll() is None,'START_FAILED')
                text=log.read_text(errors='ignore')
                m=re.search(r'(?:Private launch|dsh web): (http://127\.0\.0\.1:'+str(port)+r'/\S+)',text)
                if m:
                    require('did not activate' not in text,'INACTIVE_PLUGIN')
                    yield m[1]
                    return
                time.sleep(.1)
            raise ValueError('START_TIMEOUT')
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:proc.wait(timeout=15)
                except sp.TimeoutExpired:proc.kill();proc.wait()
            if sys.exc_info()[0] is None:require(proc.returncode==0,'UNCLEAN_EXIT')

def inspect_generation(host,folder,versions):
    for app,version in versions.items():
        files,_=resolve(app,version,host)
        dest=installed(host,folder,app,files)
        for name,data in files.items():
            path=dest/name
            require(path.is_file() and path.read_bytes()==data,'ASSET_MISMATCH '+name)
    if host=='independent':
        require(json.loads((folder/'enrolled.json').read_bytes())==list(versions),'DIRECTORY_MISMATCH')
        for name,sha in CAT['inputs'].items():
            if name.startswith('runtime/'):require(digest((folder/name[8:]).read_bytes())==sha,'RUNTIME_DRIFT')
        probe=sp.run(['node','seal.mjs','--check'],cwd=folder,env=environment(folder,folder/'scratch',0),capture_output=True)
        require(probe.returncode==0,'SEAL_MISMATCH')

def health(host,folder,versions):
    inspect_generation(host,folder,versions)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    with tempfile.TemporaryDirectory(dir=folder) as temp:
        root=Path(temp)
        with boot(host,folder,root/'scratch',port,root/'boot.log') as link:
            cookies=SimpleCookie()
            def get(path):
                c=http.client.HTTPConnection('127.0.0.1',port,timeout=6)
                try:
                    c.request('GET',path,headers={'Cookie':'; '.join(k+'='+v.value for k,v in cookies.items())})
                    r=c.getresponse()
                    for k,v in r.getheaders():
                        if k.lower()=='set-cookie':cookies.load(v)
                    return r.status,r.read()
                finally:c.close()
            u=urlsplit(link)
            get(u.path+'?'+u.query)
            status,b=get('/aasp/apps.json')
            require(status==200,'DIRECTORY_STATUS_'+str(status))
            require(sorted(x['id'] for x in json.loads(b))==sorted(versions),'DIRECTORY_MISMATCH')
            for app,version in versions.items():
                files,_=resolve(app,version,host)
                status,js=get('/aasp/'+app+'/ui.js')
                key='web/todo.js' if app=='todo' else 'web/ui.js'
                require(status==200 and js==files[key],'ASSET_MISMATCH '+app)

def installed(host,folder,name,files):
    if host=='independent':return folder/'apps'/CAT['apps'][name]['folder']
    return folder/'profile/profiles/web/node_modules'/json.loads(files['package.json'])['name']

def validate_data(data):
    roots=[data]
    for directory in (data,data/'spaces'):
        require(not directory.is_symlink(),'INVALID_WORKSPACE_PATH')
    if (data/'spaces').exists():
        roots.extend((data/'spaces').iterdir())
    for root in roots:
        require(not root.is_symlink(),'INVALID_WORKSPACE_PATH')
        for name in ('research-accounts','aasp-todo'):
            base=root/name
            require(not base.is_symlink(),'INVALID_WORKSPACE_PATH')
            if base.exists():
                for entry in base.iterdir():
                    require(not entry.is_symlink(),'INVALID_ACCOUNT_PATH')
        validate_root(root)

def validate_root(data):
    for pattern in ('aasp-todo/*/*.json','research-accounts/*/workspace.json'):
        for p in data.glob(pattern):
            require(not p.is_symlink(),'INVALID_WORKSPACE_PATH')
            d=json.loads(p.read_bytes())
            require(type(d.get('format')) is int and d['format']==1,'UNSUPPORTED_DATA')
            if p.name=='workspace.json':
                require(all(isinstance(d.get(k),list) for k in ('threads','reports','library','deliveries')),'INVALID_RESEARCH')
            else:require(d.get('appId')=='todo' and isinstance(d['items']['tasks'],list),'INVALID_TODO')

def policy(doc):
    labels=doc['permissions']
    require(isinstance(labels,list) and all(isinstance(x,str) and x.strip() for x in labels)
            and len(set(labels))==len(labels),'INVALID_PERMISSIONS')
    return dict(requires=doc['requires'],permissions=sorted(labels),agent=doc['agent'],entry=doc['entry'])

class Deployment:
    def __init__(self,home,host):
        self.home=Path(home).resolve()
        self.host=host
        self.data=self.home/'data'
        self.pointer=self.home/'current.json'
        self.home.mkdir(mode=0o700,parents=True,exist_ok=True)
    @contextmanager
    def locked(self):
        with (self.home/'lock').open('a') as f:
            try:fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:raise ValueError('PROFILE_BUSY')
            self.recover_policy()
            yield f
    def prepare_policy(self,folder,old,target):
        if self.host!='independent':return
        path=self.data/'host.json'
        require(not self.data.is_symlink(),'INVALID_WORKSPACE_PATH')
        probe=sp.run(['node','--input-type=module','-e',
            "import {readHost} from './runtime/spaces.mjs';readHost(process.argv[1])",
            str(self.data)],cwd=BASE,capture_output=True)
        require(not probe.returncode,'INVALID_WORKSPACE_STATE')
        if not path.exists():return
        before=path.read_bytes()
        s=json.loads(before)
        changed=False
        for name in set(old)^set(target):
            if name not in s['apps']:continue
            a=s['apps'][name]
            a.update(installed=name in target,enabled=name in target,model=False,components=False,binding=None)
            changed=True
        if not changed:return
        s['rev']+=1
        require(s['rev']<2**53,'INVALID_WORKSPACE_STATE')
        after=json.dumps(s,separators=(',',':')).encode()
        hashes=json.dumps([digest(before),digest(after)]).encode()
        for name,data in [('policy.next',after),('policy.pending',hashes)]:
            with (folder/name).open('xb') as f:
                os.fchmod(f.fileno(),0o600)
                f.write(data);f.flush();os.fsync(f.fileno())

    def recover_policy(self):
        # Only the selected generation may finish a transition. Rollback always
        # builds a new generation, so a prior grant is never replayed.
        if self.host!='independent' or not self.pointer.exists():return
        folder=self.home/self.state()['generation']
        marker=folder/'policy.pending'
        require(folder.is_dir() and not folder.is_symlink(),'INVALID_GENERATION')
        try:marker.lstat()
        except FileNotFoundError:
            require(not os.path.lexists(folder/'policy.next'),'POLICY_RECOVERY_REQUIRED')
            return
        try:
            path=self.data/'host.json'
            candidate=folder/'policy.next'
            require(not self.data.is_symlink() and not path.is_symlink() and path.is_file()
                    and not marker.is_symlink() and marker.is_file(),'INVALID_WORKSPACE_PATH')
            before,after=json.loads(marker.read_bytes())
            current=digest(path.read_bytes())
            if current!=after:
                require(current==before and not candidate.is_symlink() and candidate.is_file()
                        and digest(candidate.read_bytes())==after,'POLICY_CONFLICT')
                os.replace(candidate,path)
            marker.unlink()
        except Exception as e:raise ValueError('POLICY_RECOVERY_REQUIRED') from e

    def state(self):
        if not self.pointer.exists():return dict(host=self.host,versions={},previous=None)
        state=json.loads(self.pointer.read_bytes())
        require(state['host']==self.host,'HOST_MISMATCH')
        require(re.fullmatch('[0-9a-f]{32}',state['generation']),'INVALID_GENERATION')
        require(state['catalog']==digest((BASE/'catalog.json').read_bytes()),'CATALOG_CHANGED')
        return state
    def check(self):
        s=self.state()
        if s.get('generation'):
            require(not any(os.path.lexists(self.home/s['generation']/name)
                            for name in ('policy.pending','policy.next')),'POLICY_RECOVERY_REQUIRED')
        require(s['versions'],'NO_APPLICATIONS')
        dependencies(self.host)
        validate_data(self.data)
        folder=self.home/s['generation']
        for app,v in s['versions'].items():
            files,_=resolve(app,v,self.host)
            dest=installed(self.host,folder,app,files)
            for name,b in files.items():require((dest/name).read_bytes()==b,'INSTALLED_DRIFT')
        inspect_generation(self.host,folder,s['versions'])
        return folder
    def change(self,op,names=(),latest=True):
        with self.locked():
            state=self.state()
            old=state['versions']
            target=old.copy()
            if op=='rollback':
                require(state['previous'] is not None and not names,'NO_ROLLBACK')
                target=state['previous']
            else:
                for app in names or (CAT['apps'] if op=='install' else old):
                    row=CAT['apps'][app]
                    require((app in old)==(op!='install'),'INSTALL_STATE '+app)
                    if op=='remove':del target[app]
                    elif op in ('install','upgrade'):
                        target[app]=row['releases'][-1]['version'] if latest or op=='upgrade' else row['base']
                    else:raise ValueError('INVALID_ACTION')
            require(old!=target,'NO_CHANGE')
            dependencies(self.host)
            validate_data(self.data)
            for app,v in target.items():
                doc=resolve(app,v,self.host)[1]
                base=CAT['apps'][app]['policyBaseline']
                require(doc['lifecycle']==base['lifecycle'],'RETENTION_REVIEW')
                require(policy(doc)==policy(base),'POLICY_CHANGED')
            gen=uuid.uuid4().hex
            folder=self.home/gen
            folder.mkdir(mode=0o700)
            try:
                if target:
                    materialize(self.host,folder,target)
                    health(self.host,folder,target)
                result=dict(host=self.host,generation=gen,versions=target,previous=old,catalog=digest((BASE/'catalog.json').read_bytes()))
                self.prepare_policy(folder,old,target)
                tmp=folder/'pending'
                with tmp.open('x') as f:
                    json.dump(result,f);f.flush();os.fsync(f.fileno())
                os.replace(tmp,self.pointer)
                self.recover_policy()
            except Exception:
                if self.state().get('generation')!=gen:shutil.rmtree(folder)
                raise
            return result

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(allow_abbrev=False)
    p.add_argument('--home',type=Path,required=True)
    p.add_argument('--host',choices=['independent','dsh'],required=True)
    p.add_argument('--port',type=int,default=34930)
    p.add_argument('--live',type=Path)
    p.add_argument('--space',action='append',help='Research workspace ID (default: current Research workspace)')
    p.add_argument('--latest',action='store_true')
    p.add_argument('action',choices=['account','install','upgrade','rollback','remove','status','verify','serve'])
    p.add_argument('apps',nargs='*')
    a=p.parse_intermixed_args()
    if a.space is not None:
        require(len(a.space)==1,'AMBIGUOUS_WORKSPACE')
        a.space=a.space[0]
    require(a.space is None or a.action=='account' and a.apps!=['spaces'],'ACCOUNT_SPACE_ONLY')
    require(not a.live or a.action=='serve' and a.live.is_file(),'LIVE_SERVE_ONLY')
    if a.action=='account':
        require(not a.latest,'ACCOUNT_ARGUMENTS')
        if a.apps==['bind']:
            require(a.host=='independent' and a.space,'EXPLICIT_INDEPENDENT_SPACE_REQUIRED')
        elif a.apps!=['spaces']:
            require(len(a.apps) in (2,3),'ACCOUNT_ARGUMENTS')
            op,user,*grant=a.apps
            require((op in ('create','rotate') and not grant) or (op in ('allow','deny') and grant),'ACCOUNT_OPERATION')
        d=Deployment(a.home,a.host)
        with d.locked():
            folder=d.check()
            app='research-workspace'
            require(app in d.state()['versions'],'RESEARCH_REQUIRED')
            path=installed(a.host,folder,app,resolve(app,d.state()['versions'][app],a.host)[0])
            sp.run(['node',str(BASE/'account.mjs'),str(path/'access.js'),str(d.data),a.host,json.dumps(a.space),*a.apps],check=True,env=environment(folder,d.data,0))
        return
    require(all(x in CAT['apps'] for x in a.apps) and len(set(a.apps))==len(a.apps),'INVALID_SELECTION')
    require(not a.latest or a.action=='install','INVALID_FLAG')
    d=Deployment(a.home,a.host)
    if a.action in ('serve','verify','status'):
        require(not a.apps,'UNEXPECTED_APPS')
        with d.locked() as lock:
            if a.action!='status':
                folder=d.check()
                if a.action=='serve':
                    require(1024<=a.port<=65535,'INVALID_PORT')
                    os.set_inheritable(lock.fileno(),True)
                    env=environment(folder,d.data,a.port)
                    if a.live and a.host=='independent':env['AASP_MODEL_ENV']=str(a.live.resolve())
                    elif a.live:env['AASP_TODO_LIVE_ENV']=env['AASP_RESEARCH_LIVE_ENV']=str(a.live.resolve())
                    os.chdir(folder)
                    cmd=command(a.host,a.port)
                    os.execvpe(cmd[0],cmd,env)
                health(a.host,folder,d.state()['versions'])
            print(json.dumps(d.state()))
    else:print(json.dumps(d.change(a.action,a.apps,True)))
if __name__=='__main__':main()
