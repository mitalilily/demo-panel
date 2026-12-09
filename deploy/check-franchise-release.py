"""Build and test only the staged Demo Panel release; never use the production DB for tests."""
import json, os, pathlib, secrets, subprocess, sys
base=pathlib.Path('/opt/demo-panel')
release=json.loads((base/'.secrets/franchise-release.json').read_text())
stage=pathlib.Path(release['stage']);assert stage.resolve().is_relative_to(base/'releases')
env=dict(os.environ,PATH=str(base/'runtime/node/bin')+':'+os.environ['PATH'],NODE_OPTIONS='--max-old-space-size=1536',PUPPETEER_SKIP_DOWNLOAD='true',NODE_NO_WARNINGS='1')
values=json.loads((base/'.secrets/credentials.json').read_text())
password=secrets.token_hex(24)
script='''const admin=db.getSiblingDB('admin');admin.auth('demo_panel_root',%s);const t=admin.getSiblingDB('demo_panel_franchise_test');if(t.getUser('demo_panel_portal_test'))t.updateUser('demo_panel_portal_test',{pwd:%s,roles:[{role:'dbOwner',db:'demo_panel_franchise_test'},{role:'dbOwner',db:'demo_panel_feature_test'}]});else t.createUser({user:'demo_panel_portal_test',pwd:%s,roles:[{role:'dbOwner',db:'demo_panel_franchise_test'},{role:'dbOwner',db:'demo_panel_feature_test'}]});'''%(json.dumps(values['database_root']),json.dumps(password),json.dumps(password))
subprocess.run(['docker','exec','-i','demo-panel-mongo','mongosh','--quiet'],input=script.encode(),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
for workspace in ([] if '--tests-only' in sys.argv else ['server','client','admin','franchise']):
 log=stage/(workspace+'-build.log')
 with log.open('w') as out: result=subprocess.run(['nice','-n','10','npm','run','build','--workspace='+workspace],cwd=stage,env=env,stdout=out,stderr=subprocess.STDOUT)
 if result.returncode: print(log.read_text()[-7000:],flush=True);raise SystemExit(result.returncode)
 print(workspace.upper()+'_BUILD_PASSED',flush=True)
try:
 for database,script_name in [('demo_panel_franchise_test','franchiseSmokeTest.ts'),('demo_panel_feature_test','adminOperationsSmokeTest.ts')]:
  testenv=dict(env,MONGODB_URI='mongodb://demo_panel_portal_test:'+password+'@127.0.0.1:27390/'+database+'?authSource=demo_panel_franchise_test&retryWrites=false',LOCAL_STORAGE_DIR=str(stage/'test-storage'))
  log=stage/(script_name+'.log')
  with log.open('w') as out: result=subprocess.run(['nice','-n','10','node','--import','tsx','src/scripts/'+script_name],cwd=stage/'server',env=testenv,stdout=out,stderr=subprocess.STDOUT)
  if result.returncode: print(log.read_text()[-8500:],flush=True);raise SystemExit(result.returncode)
  print(log.read_text()[-1800:],flush=True)
 (stage/'.checks-passed').write_text('Builds and isolated backend tests passed\n')
 print('FRANCHISE_RELEASE_CHECKS_PASSED',flush=True)
finally:
 cleanup="const a=db.getSiblingDB('admin');a.auth('demo_panel_root',%s);a.getSiblingDB('demo_panel_franchise_test').dropUser('demo_panel_portal_test');"%json.dumps(values['database_root'])
 subprocess.run(['docker','exec','-i','demo-panel-mongo','mongosh','--quiet'],input=cleanup.encode(),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
