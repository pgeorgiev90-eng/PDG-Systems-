"""Loopback-only regression test for the actual PHP relay with temporary SQLite and synthetic worker credentials."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import socket
import sqlite3
import subprocess
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

MODEL = "qwen4-35b-a3b-ud-q4_k_m"
PRIMARY = "test-only-primary-token"
LEGACY = "test-only-retired-token"

def main():
    source = Path("ai-chat/relay.php").read_text()
    for variable, token in [("primaryWorker", PRIMARY), ("legacyWorker", LEGACY)]:
        digest = hashlib.sha256(token.encode()).hexdigest()
        source, n = re.subn(r"(\$" + variable + r" = hash_equals\(')[0-9a-f]{64}('.*, \$presented\);)", r"\g<1>"+digest+r"\g<2>", source)
        assert n == 1, variable
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        (base/"relay.php").write_text(source)
        private = base/"private"; private.mkdir()
        # Verify the migration against a pre-existing, unversioned queue.
        old = "a"*48
        dbpath = private/"queue.sqlite"
        with sqlite3.connect(dbpath) as db:
            db.execute("CREATE TABLE jobs (id TEXT PRIMARY KEY, client TEXT NOT NULL, question TEXT NOT NULL, created INTEGER NOT NULL, lease INTEGER NOT NULL DEFAULT 0, answer TEXT)")
            db.execute("INSERT INTO jobs(id,client,question,created,answer) VALUES(?,?,?,?,?)", (old,"test","",int(time.time()),"old fallback"))
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0)); port=sock.getsockname()[1]
        env = dict(os.environ, PDG_CHAT_PRIVATE_DIR=str(private), PHP_CLI_SERVER_WORKERS="4")
        with (base/"php.log").open("w+") as log:
            proc=subprocess.Popen(["php","-S",f"127.0.0.1:{port}","-t",str(base)],env=env,stdout=log,stderr=log,start_new_session=True)
            def call(op, payload=None, token=None, suffix="", origin=None):
                headers={}
                if token: headers["Authorization"]="Bearer "+token
                if origin: headers["Origin"]=origin
                data=None if payload is None else json.dumps(payload).encode()
                if data is not None: headers["Content-Type"]="application/json"
                req=Request(f"http://127.0.0.1:{port}/relay.php?op={op}{suffix}",data=data,headers=headers)
                try:
                    with urlopen(req, timeout=8) as response:
                        return response.status,json.load(response)
                except HTTPError as exc:
                    return exc.code,json.load(exc)
            def submit(q,origin=None):
                status,result=call("submit",{"question":q},origin=origin)
                assert status==202,(status,result)
                return result["id"]
            def claim(token=PRIMARY):
                status,result=call("claim",{},token)
                assert status==200,(status,result)
                return result["job"]
            def status(id):
                code,result=call("status",suffix="&id="+id)
                assert code==200
                return result
            def finish(id,answer,token=PRIMARY,model=MODEL):
                return call("finish",{"id":id,"answer":answer,"model":model},token)
            def release(id):
                assert call("release",{"id":id},PRIMARY)==(200,{"ok":True})
            def advance_retry(id):
                with sqlite3.connect(dbpath,timeout=5) as db:
                    db.execute("UPDATE job_attempts SET retry_at=0 WHERE id=?",(id,))
            try:
                for _ in range(50):
                    try:
                        if call("claim",{})[0]==401:break
                    except OSError:time.sleep(.1)
                else:raise AssertionError("PHP relay failed to start")
                assert status(old)["status"]=="failed", "Old unverified result must never become success"
                first=submit("Първи въпрос")
                second=submit("Втори въпрос с история", "https://pdgclima.bg")
                assert claim(LEGACY) is None
                with concurrent.futures.ThreadPoolExecutor(2) as pool:
                    jobs=list(pool.map(lambda _:claim(),range(2)))
                winners=[j for j in jobs if j]
                assert len(winners)==1 and winners[0]["id"]==first, jobs
                assert claim(LEGACY) is None
                assert finish(first,"bad",LEGACY)[0]==403
                assert finish(first,"bad",model="pdg-asistent:latest")[0]==400
                assert claim() is None, "A second claim cannot overlap the first"
                assert finish(first,"Отговор 1")== (200,{"ok":True,"accepted":True})
                assert status(first)=={"status":"done","answer":"Отговор 1","model":MODEL}
                assert claim()["id"]==second
                release(second)
                assert status(second)["status"]=="pending"
                assert claim(LEGACY) is None and claim() is None
                advance_retry(second)
                assert claim()["id"]==second
                assert finish(second,"Отговор 2")[1]["accepted"]
                assert status(second)["model"]==MODEL
                assert finish(second,"duplicate")[1]["accepted"] is False
                third=submit("Трети въпрос — грешка")
                assert claim()["id"]==third
                release(third);advance_retry(third)
                assert claim()["id"]==third
                release(third)
                assert status(third)["status"]=="failed" and "answer" not in status(third)
                assert claim() is None and claim(LEGACY) is None
                assert finish(third,"late")[1]["accepted"] is False
                assert call("feedback",{"id":third,"helpful":True})[0]==404
                fourth=submit("Четвърти въпрос")
                assert call("maintenance",{"seconds":60},PRIMARY)[0]==200
                assert claim() is None and claim(LEGACY) is None
                assert call("maintenance",{"seconds":0},PRIMARY)[0]==200
                assert claim()["id"]==fourth
                assert finish(fourth,"Отговор 4")[1]["accepted"]
                print("PUBLIC_QWEN4_QUEUE_REGRESSION_PASS")
            except Exception:
                log.seek(0)
                print(log.read()[-6000:])
                raise
            finally:
                os.killpg(proc.pid,signal.SIGTERM)
                proc.wait(timeout=5)

if __name__=="__main__":
    main()
