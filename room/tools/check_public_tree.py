"""Check the Git index, not the developer's private working files. Never print matched values."""
from pathlib import Path, PurePosixPath
import re
import struct
import subprocess
import zlib

REPO = Path(__file__).resolve().parents[2]
WORKFLOW = ".github/workflows/room-checks.yml"
ROOT = {".gitattributes",".gitignore",".dockerignore","Dockerfile","LICENSE","README.md","SECURITY.md",
        "compose.yaml","compose.serial.yaml","requirements.txt"}
TEXT = {
    r"app/(?:__init__|main|receiver|room)\.py",
    r"static/(?:index\.html|styles/krabs-v3\.css|js/(?:app|state|utils|render)\.js)",
    r"static/assets/krabs-lagoon/layout-v3\.json",
    r"tests/(?:__init__|test_[a-z_]+)\.py",
    r"tools/(?:check_ui|check_public_tree)\.py",
    r"firmware/(?:README\.md|MeshCore-LICENSE\.txt|heltec-v3-room-export\.patch|make_local_config\.py)",
}
ART = re.compile(r"static/assets/krabs-lagoon/(?:backgrounds/krabs-lagoon-room-(?:desktop|mobile|ultrawide)-v3|"
                 r"branding/(?:favicon|krabs-lagoon-logo)|character/krab-avatar-(?:idle|alert|reading|celebrate|sleepy)|"
                 r"effects/(?:bubble-particles|packet-burst-[123]|screen-scanlines|signal-wave-loop-6frame)|"
                 r"icons/icon-(?:chat|health|mqtt|node|packet|radio)|"
                 r"overlays/(?:foreground-desk-overlay|glass-screen-reflection))\.png")
SENSITIVE = re.compile(r"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|"
                       r"\b(?:gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[A-Z0-9]{16})|"
                       r"discord(?:app)?\.com/api/webhooks/[0-9]+/|"
                       r"\b(?:192\.168\.|10\.[0-9]{1,3}\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)[0-9]{1,3}\.[0-9]{1,3}\b|"
                       r"(?i:[a-z]:[\\/]Users[\\/]|/(?:opt|srv|home)/[a-z][\w.-]+/)|"
                       r"\b[0-9a-fA-F]{64}\b")


def png_clean(blob):
    if not blob.startswith(b"\x89PNG\r\n\x1a\n"):
        return False
    pos=8
    while pos+12<=len(blob):
        n,kind=struct.unpack_from(">I4s",blob,pos)
        if kind not in (b"IHDR",b"IDAT",b"IEND",b"PLTE",b"tRNS",b"sRGB",b"gAMA",b"cHRM",b"pHYs") or pos+n+12>len(blob):
            return False
        if zlib.crc32(blob[pos+4:pos+n+8])!=struct.unpack_from(">I",blob,pos+n+8)[0]:
            return False
        pos+=n+12
        if kind==b"IEND":
            return n==0 and pos==len(blob)
    return False


def main():
    total=0
    files = subprocess.check_output(
        ["git","ls-files","--stage","-z","--","room/",WORKFLOW], cwd=REPO)
    for entry in files.split(b"\0"):
        if not entry:continue
        meta,path=entry.decode().split("\t",1);mode,oid,stage=meta.split()
        name=path.removeprefix("room/")
        if mode not in ("100644","100755") or stage!="0" or not (
                path==WORKFLOW or name in ROOT or any(re.fullmatch(p,name) for p in TEXT)
                or ART.fullmatch(name) or name=="docs/room-demo.png"):
            raise SystemExit("Unreviewed file type/path: "+path)
        blob=subprocess.check_output(["git","cat-file","blob",oid],cwd=REPO)
        if len(blob)>8*1024*1024:
            raise SystemExit("Unexpected file size: "+name)
        if PurePosixPath(name).suffix==".png":
            ok=png_clean(blob)
        else:
            value=blob.decode("utf-8")
            ok="\x00" not in value and not SENSITIVE.search(value)
        if not ok:raise SystemExit("Review required: "+name)
        total+=1
    print(f"{total} allowlisted files; text and PNG structure checks passed.")


if __name__=="__main__":
    main()
