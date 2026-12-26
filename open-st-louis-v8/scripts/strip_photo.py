"""Remove EXIF/XMP/comments from a JPEG. Does NOT blur faces or plates."""
import sys,struct
d=open(sys.argv[1],"rb").read()
assert d[:2]==b"\xff\xd8","not a JPEG"
out,i=bytearray(d[:2]),2
while i+4<=len(d) and d[i]==0xFF and d[i+1]!=0xDA:
    n=struct.unpack(">H",d[i+2:i+4])[0]+2
    if d[i+1] not in(0xE1,0xED,0xFE): out+=d[i:i+n]
    i+=n
out+=d[i:]
open(sys.argv[2],"wb").write(out)
