"""Fetch pinned official tools; verify SHA-256 before bundling. No runtime installers."""
import hashlib, io, os, platform, urllib.request, zipfile, subprocess, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]/'src-tauri'/'youtube-tools'
ROOT.mkdir(exist_ok=True)
FILES={
 'yt-dlp.exe':('https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp.exe','4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6'),
 'yt-dlp_macos':('https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp_macos','1f5896e8d8f6a29c97ce1b9831923284cbe852d086a52b9d7286065e5bbed619'),
 'deno-x86_64-pc-windows-msvc.zip':('https://github.com/denoland/deno/releases/download/v2.9.9/deno-x86_64-pc-windows-msvc.zip','efdeb5d780faba02b4af2dddaaae6b360c188f97f0e43774df56e0240b7aeade'),
 'deno-aarch64-apple-darwin.zip':('https://github.com/denoland/deno/releases/download/v2.9.9/deno-aarch64-apple-darwin.zip','09a92f9c78ae8f6215631156dd5585f038aa81f9e20d185d6f8a7dcfe925e17f'),
 'deno-x86_64-apple-darwin.zip':('https://github.com/denoland/deno/releases/download/v2.9.9/deno-x86_64-apple-darwin.zip','a9b39ef1fb1839eb3a5c37573f3967ce43be4ea0cc0592cacec7a924b2f9e6cb')}
items=['yt-dlp.exe','deno-x86_64-pc-windows-msvc.zip'] if platform.system()=='Windows' else ['yt-dlp_macos','deno-aarch64-apple-darwin.zip','deno-x86_64-apple-darwin.zip']
for name in ([] if '--licenses-only' in sys.argv else items):
 url,digest=FILES[name]
 print('Downloading and verifying',name,flush=True)
 with urllib.request.urlopen(url,timeout=120) as response: data=response.read()
 if hashlib.sha256(data).hexdigest()!=digest: raise RuntimeError('Checksum mismatch: '+name)
 if name.endswith('.zip'):
  target='deno.exe' if 'windows' in name else 'deno-'+('arm64' if 'aarch64' in name else 'x64')
  with zipfile.ZipFile(io.BytesIO(data)) as archive:
   data=archive.read('deno.exe' if 'windows' in name else 'deno')
 else: target=name
 path=ROOT/target;path.write_bytes(data);path.chmod(0o755)
print('Verified tools ready.',flush=True)

for name,url in {
 'Deno-LICENSE.md':'https://raw.githubusercontent.com/denoland/deno/v2.9.9/LICENSE.md',
 'yt-dlp-LICENSE.txt':'https://raw.githubusercontent.com/yt-dlp/yt-dlp/2026.12.12/LICENSE',
 'yt-dlp-THIRD_PARTY_LICENSES.txt':'https://raw.githubusercontent.com/yt-dlp/yt-dlp/2026.12.12/THIRD_PARTY_LICENSES.txt',
}.items():
 with urllib.request.urlopen(url,timeout=30) as response: (ROOT/name).write_bytes(response.read())
print('Bundled third-party licenses.',flush=True)
