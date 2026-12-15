import {execFileSync} from 'node:child_process';
// Access Keychain through the same native Python client used to create the
// records. Child stdout is captured in memory, never forwarded to the terminal.
export function praiseChartsCredentials(branch='main'){
 if(!['main','backend-setup'].includes(branch))throw Error('Unknown PraiseCharts credential environment.');
 const program=`import ctypes as c,json,sys
s=c.CDLL('/System/Library/Frameworks/Security.framework/Security')
s.SecKeychainFindGenericPassword.argtypes=[c.c_void_p,c.c_uint32,c.c_char_p,c.c_uint32,c.c_char_p,c.POINTER(c.c_uint32),c.POINTER(c.c_void_p),c.c_void_p]
s.SecKeychainItemFreeContent.argtypes=[c.c_void_p,c.c_void_p]
service=sys.argv[1].encode();result={}
for name,variable in [('consumer-key','PRAISECHARTS_CONSUMER_KEY'),('consumer-secret','PRAISECHARTS_CONSUMER_SECRET')]:
 account=name.encode();length=c.c_uint32();value=c.c_void_p()
 status=s.SecKeychainFindGenericPassword(None,len(service),service,len(account),account,c.byref(length),c.byref(value),None)
 if status:raise RuntimeError('Keychain read failed')
 result[variable]=c.string_at(value,length.value).decode()
 s.SecKeychainItemFreeContent(None,value)
print(json.dumps(result))`;
 try{return JSON.parse(execFileSync('python3',['-c',program,'acity-worship/praisecharts/'+branch],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:10000}));}catch{throw Error('PraiseCharts credentials are unavailable in macOS Keychain for '+branch+'.');}
}
