import ftplib
import io
import json
import os
import ssl
import subprocess
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

BASE = 'https://pdgsystems.bg/'
FILES = {
    'assets/data/solax-battery-compatibility.json': 'assets/data/solax-battery-compatibility.json',
    'api/solax-battery-compatibility.php': 'api/solax-battery-compatibility.php',
    'solax-compatibility.js': 'solax-compatibility.js',
    'pdg-helper.js': 'pdg-helper.js',
    'api/site-ai-chat.php': 'ai-chat/relay.php',
    'ai-chat.html': 'ai-chat/index.html',
}
event_path = os.environ.get('GITHUB_EVENT_PATH')
event = json.loads(Path(event_path).read_text()) if event_path else {}
changed = {
    path for commit in event.get('commits') or []
    for action in ('added', 'modified', 'removed')
    for path in commit.get(action, ())
}
if not changed and event.get('before') and event.get('after'):
    before, after = event['before'], event['after']
    subprocess.run(['git', 'fetch', '--depth=1', 'origin', before], check=True)
    diff = subprocess.check_output(['git', 'diff', '--name-only', before, after], text=True)
    changed = set(diff.splitlines())
chat_files = {'ai-chat/relay.php', 'ai-chat/index.html', 'scripts/publish_ai_chat.py'}
chat_regression_files = {'tests/pdg-ai-ui.test.cjs', 'tests/public_chat_queue_test.py',
                         '.github/workflows/qwen4-public-queue-regression.yml'}
chat_only = bool(changed & chat_files) and changed <= chat_files | chat_regression_files
if chat_only:
    FILES = {name: FILES[name] for name in ('api/site-ai-chat.php', 'ai-chat.html')}
relay_only = chat_only and '[relay-only]' in (event.get('head_commit') or {}).get('message', '')
if relay_only:
    FILES = {'api/site-ai-chat.php': FILES['api/site-ai-chat.php']}
suffix = '.pdg-' + os.environ['GITHUB_SHA'][:12]

def verify_relay():
    check = Request(BASE + 'api/site-ai-chat.php?op=claim', data=b'{}', headers={'Content-Type':'application/json','Accept':'application/json','Cache-Control':'no-cache'})
    try:
        with urlopen(check, timeout=20) as response:
            raise RuntimeError(f'Unexpected relay response: {response.status} {response.geturl()} {response.headers.get("Content-Type")}')
    except HTTPError as exc:
        if exc.code != 401 or json.load(exc) != {'error':'Unauthorized'}:
            raise

def load_file(ftp, name):
    body = io.BytesIO()
    try:
        ftp.retrbinary('RETR ' + name, body.write)
    except ftplib.error_perm as exc:
        if not str(exc).startswith('550'):
            raise
        return None
    return body.getvalue()

with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=50) as ftp:
    ftp.connect(os.environ['FTP_HOST'], 21)
    ftp.host = 'host-185-80-2-82.superhosting.bg'
    ftp.login(os.environ['FTP_USER'],os.environ['FTP_PASSWORD'])
    ftp.prot_p()
    ftp.cwd('/')
    try:
        ftp.mkd('assets/data')
    except ftplib.error_perm:
        ftp.cwd('assets/data')
        ftp.cwd('/')
    backups = {name:load_file(ftp,name) for name in FILES}
    replaced = []
    try:
        for name in FILES:
            data = Path(FILES[name]).read_bytes()
            stage = name + suffix
            ftp.storbinary('STOR ' + stage, io.BytesIO(data))
            if load_file(ftp,stage) != data:
                raise RuntimeError('Upload verification failed for ' + name)
            ftp.rename(stage,name)
            replaced.append(name)
            if name == 'api/site-ai-chat.php':
                verify_relay()
        if 'ai-chat.html' in FILES:
            with urlopen(BASE+'ai-chat.html?v='+os.environ['GITHUB_SHA'],timeout=20) as response:
                if response.read() != Path('ai-chat/index.html').read_bytes():
                    raise RuntimeError('Unexpected public page content')
        if not chat_only:
            with urlopen(BASE + 'api/solax-battery-compatibility.php?v=' + os.environ['GITHUB_SHA'], timeout=20) as response:
                expected = Path(FILES['assets/data/solax-battery-compatibility.json']).read_bytes()
                if response.read() != expected or response.headers.get('Access-Control-Allow-Origin') != '*':
                    raise RuntimeError('Public compatibility API verification failed')
            with urlopen(BASE + 'solax-compatibility.js?v=' + os.environ['GITHUB_SHA'], timeout=20) as response:
                if response.read() != Path(FILES['solax-compatibility.js']).read_bytes():
                    raise RuntimeError('Public checker verification failed')
            print('Verified chat and cross-origin SolaX catalogue')
        else:
            print('Verified the published chat and relay')
    except Exception:
        for name in reversed(replaced):
            old = backups[name]
            if old is None:
                ftp.delete(name)
            else:
                stage = name + suffix
                ftp.storbinary('STOR ' + stage, io.BytesIO(old))
                ftp.rename(stage,name)
        raise
