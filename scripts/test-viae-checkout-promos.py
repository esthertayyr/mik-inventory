import concurrent.futures,json,os,urllib.request,urllib.error,uuid
URL='https://ambnzziseuccncfuvoaz.supabase.co/functions/v1/viae-web-checkout'
def prepare(code='',market='PH',qty=1,test=True):
    body={'action':'prepare','id':str(uuid.uuid4()),'buyerKey':uuid.uuid4().hex+uuid.uuid4().hex,'name':'VIAE PROMO TEST','email':'viaeph@gmail.com','market':market,'emailConfirmed':True,'termsAccepted':True,'promoCode':code,'items':[{'code':'C102','format':'digital','quantity':qty}]}
    headers={'Content-Type':'application/json'}
    if test:headers['x-viae-test-key']=os.environ['VIAE_TEST_KEY']
    try:
        with urllib.request.urlopen(urllib.request.Request(URL,json.dumps(body).encode(),headers),timeout=90) as response:return response.status,json.load(response)
    except urllib.error.HTTPError as error:return error.code,json.load(error)
def expect(label,result,amount=None,error=None):
    status,data=result
    if amount is not None:assert status==200 and float(data['amount'])==amount,(label,result)
    if error is not None:assert status>=400 and error.lower() in data.get('error','').lower(),(label,result)
    print(label,status,json.dumps(data))
expect('No code',prepare(),600)
expect('Unknown code',prepare('DOES_NOT_EXIST_A491'),error='invalid')
expect('Review percent PHP',prepare('TEST_REVIEW10_A491'),540)
expect('Per email limit',prepare('TEST_REVIEW10_A491'),error='usage limit')
expect('Fixed discount USD',prepare('TEST_FIXED64_A491','INT'),12)
expect('Quantity offer beats weaker promo',prepare('TEST_BEST2_A491',qty=3),1710)
expect('Test code blocked in live checkout',prepare('TEST_FIXED64_A491',test=False),error='invalid')
with concurrent.futures.ThreadPoolExecutor(2) as pool:results=list(pool.map(lambda _:prepare('TEST_ONE_USE_A491'),range(2)))
assert sum(s==200 for s,_ in results)==1,results
assert any('usage limit' in d.get('error','').lower() for s,d in results if s!=200),results
print('Concurrent final-use reservation PASS')
