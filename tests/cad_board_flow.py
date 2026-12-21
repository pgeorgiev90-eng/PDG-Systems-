import http.cookiejar,json,urllib.request,urllib.error
BASE='http://127.0.0.1:8199/'
class Policy(http.cookiejar.DefaultCookiePolicy):
 def return_ok_secure(self,c,r):return True
def client():return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar(policy=Policy())))
def req(c,path,data=None,csrf=None):
 h={}
 if data is not None:h['Content-Type']='application/json'
 if csrf:h['X-CSRF-Token']=csrf
 r=urllib.request.Request(BASE+path,data=json.dumps(data).encode() if data is not None else None,headers=h,method='POST' if data is not None else 'GET')
 try:
  with c.open(r,timeout=15) as x:return x.status,json.load(x)
 except urllib.error.HTTPError as x:return x.code,json.load(x)
def check(x,m):
 if not x:raise AssertionError(m)
def login(email,password):
 c=client();_,s=req(c,'api/account-draft.php?action=session');code,_=req(c,'api/account-draft.php?action=login',{'email':email,'password':password},s['csrf']);check(code==200,'login '+email);_,s=req(c,'api/account-draft.php?action=session');return c,s['csrf']

owner,csrf=login('customer@example.test','Customer-test-123456')
other,other_csrf=login('admin@example.test','Admin-test-123456')
def save(editor,name,project,**meta):
    status,result=req(owner,'api/my-projects.php',dict(action='save',editor=editor,name=name,project=project,**meta),csrf)
    assert status==200,result
    return result['meta']['id']

api='api/electric-board.php'
electric={'version':2,'items':[{'type':'MCB','name':'private-client','rating':'B16','sku':'BM617116--'}],
          'cabinet':{'sku':'WSA8060260'},'connections':[],'busbars':[]}
panel=save('electric','private-project',electric)
solar=save('solar','Solar',{'version':1,'planes':[]})
record={'project':panel,'revision':1}
assert req(other,api,record,other_csrf)[0]==404
assert req(owner,api,record,csrf)[0]==200
publish={**record,'action':'publish'}
assert req(other,api,publish,other_csrf)[0]==404
status,result=req(owner,api,publish,csrf)
assert status==200,result
url=BASE.rstrip('/')+result['url']
with urllib.request.urlopen(url) as r:
    page=r.read().decode()
    assert 'B16' in page and 'private-' not in page
for _ in range(2):
    assert req(owner,api,{**record,'action':'attach','solar':solar},csrf)[0]==200
req(owner,'api/electric-catalog.php')
status,result=req(owner,api+'?prices=1&solar='+str(solar))
assert status==200 and len(result['boards'])==1,result
assert result['boards'][0]['materialsCents']==21016,result
electric['items'][0]['rating']='C16'
save('electric','private-project',electric,id=panel,revision=1)
assert 'B16' in urllib.request.urlopen(url).read().decode()
record['revision']=2
assert req(owner,api,record,csrf)[0]==200
assert req(owner,api,{**record,'action':'publish'},csrf)[1]['url']==url[len(BASE)-1:]
assert 'C16' in urllib.request.urlopen(url).read().decode()
assert req(owner,api,{**record,'action':'revoke'},csrf)[0]==200
try:
    urllib.request.urlopen(url)
    raise AssertionError('Revoked code is still live')
except urllib.error.HTTPError as error:
    assert error.code==404
print('PASS: publication, ownership, revision pinning, duplicate attachment, price lookup and revocation')
