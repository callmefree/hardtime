import struct, zlib, sys, os, json

SRC = sys.argv[1]
OUT = sys.argv[2]

b = open(SRC, "rb").read()

def entries(buf):
    i = 0
    while True:
        i = buf.find(b"PK\x03\x04", i)
        if i < 0:
            return
        try:
            (sig, ver, flag, method, mtime, mdate, crc, csize, usize, nlen, elen) = struct.unpack("<IHHHHHIIIHH", buf[i:i+30])
        except struct.error:
            return
        name = buf[i+30:i+30+nlen].decode("utf-8", "replace")
        data_at = i + 30 + nlen + elen
        raw = buf[data_at:data_at+csize]
        ok = bool(name) and nlen < 200 and name.endswith((".txt", ".json")) and csize > 0
        if ok:
            try:
                if method == 8:
                    body = zlib.decompress(raw, -15)
                elif method == 0:
                    body = raw
                else:
                    body = None
            except zlib.error:
                body = None
            if body is not None:
                yield name, body
        i = data_at + max(csize, 0) if csize else data_at

os.makedirs(OUT, exist_ok=True)
seen = {}
for name, body in entries(b):
    if os.path.basename(name) != name:
        continue
    seen[name] = body

for name, body in seen.items():
    p = os.path.join(OUT, name)
    if os.path.exists(p) and os.path.getsize(p) >= len(body):
        continue
    open(p, "wb").write(body)

print("entries", len(seen))
json.dump(sorted(seen), open(os.path.join(OUT, "_index.json"), "w"), ensure_ascii=False, indent=0)