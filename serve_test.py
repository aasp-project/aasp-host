import delivery as d
import signal
def check(host,home,port):
    def cli(action):
        return [d.sys.executable,'-B',str(d.BASE/'delivery.py'),'--home',str(home),'--port',str(port),'--host',host,action]
    d.sp.run(cli('install'),check=True,stdout=d.sp.DEVNULL)
    log=home/'private.log'
    with log.open('wb') as f:
        p=d.sp.Popen(cli('serve'),stdout=f,stderr=f)
        try:
            for _ in range(300):
                d.require(p.poll() is None,'START_FAILED')
                if 'http://127.0.0.1:'+str(port)+'/' in log.read_text():break
                d.time.sleep(.1)
            else:raise RuntimeError('startup timeout')
            result=d.sp.run(cli('remove'),capture_output=True)
            d.require(result.returncode and b'PROFILE_BUSY' in result.stderr,'LOCK_FAILED')
        finally:
            p.send_signal(signal.SIGTERM)
            p.wait(timeout=20)
        d.require(p.returncode==0,'UNCLEAN_EXIT')
    d.sp.run(cli('remove'),check=True,stdout=d.sp.DEVNULL)
    print('PASS operational lock',host)
if __name__=='__main__':
    for i,host in enumerate(d.CAT['hosts']):
        with d.tempfile.TemporaryDirectory() as t:check(host,d.Path(t),34950+i)
