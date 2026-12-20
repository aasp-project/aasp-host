import io,re,zipfile

def require(ok,reason):
    if not ok: raise ValueError(reason)

def members(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        out={}
        require(sum(i.file_size for i in z.infolist())<=8*1024*1024,'SIZE_LIMIT')
        for i in z.infolist():
            name=i.filename
            require(name not in out and all(re.fullmatch('[A-Za-z0-9_-][A-Za-z0-9_.-]*',part) for part in name.split('/')),'INVALID_MEMBER')
            out[name]=z.read(i)
        return out

