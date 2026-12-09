"""Activate only SearchCraft's tested app, DB migration, PM2 processes and Nginx vhost."""
import hashlib, json, os, pathlib, secrets, subprocess
base=pathlib.Path('/opt/demo-panel');app=base/'app';assert app.resolve()==pathlib.Path('/opt/demo-panel/app')
release=json.loads((base/'.secrets/franchise-release.json').read_text());stage=pathlib.Path(release['stage']);backup=pathlib.Path(release['backup']);assert stage.resolve().is_relative_to(base/'releases')
assert (stage/'.checks-passed').exists(),'Build and isolated test checks must pass first'
credentials=base/'.secrets/credentials.json';values=json.loads(credentials.read_text())
values.setdefault('franchise_email','franchise@demo-panel.local');values.setdefault('franchise_password',secrets.token_urlsafe(22));credentials.write_text(json.dumps(values,indent=2));credentials.chmod(0o600)
env=dict(os.environ,PATH=str(base/'runtime/node/bin')+':'+os.environ['PATH'],NODE_NO_WARNINGS='1')
for line in (app/'server/.env').read_text().splitlines():
 if line and not line.startswith('#') and '=' in line:
  key,value=line.split('=',1);env[key]=value
env.update(DEMO_FRANCHISE_EMAIL=values['franchise_email'],DEMO_FRANCHISE_PASSWORD=values['franchise_password'],FRANCHISE_URL='https://franchise.searchcraftdigital.tech',RUN_FRANCHISE_CRON='true')
for command in [['npm','run','migrate:up'],['npm','run','indexes:check'],['npm','run','seed:franchise'],['npm','run','seed:franchise']]:subprocess.run(command,cwd=stage/'server',env=env,check=True)
nginx=pathlib.Path('/etc/nginx/sites-available/demo-panel.conf');previous={}
for line in (backup/'nginx-before.sha256').read_text().splitlines():
 digest,name=line.split(maxsplit=1);previous[name]=digest
for name,digest in previous.items():assert hashlib.sha256(pathlib.Path(name).read_bytes()).hexdigest()==digest,'Nginx changed since staging: '+name
# Preserve historical chunks so existing open sessions can finish loading.
subprocess.run(['rsync','-a','--exclude=node_modules','--exclude=dist','--exclude=.env','--exclude=.git','--exclude=test-storage','--exclude=*.tsbuildinfo','--exclude=*.log','--exclude=.checks-passed',str(stage)+'/',str(app)+'/'],check=True)
for workspace in ['client','admin','franchise']:
 source=stage/workspace/'dist';destination=app/workspace/'dist';destination.mkdir(parents=True,exist_ok=True)
 subprocess.run(['rsync','-a','--exclude=index.html',str(source)+'/',str(destination)+'/'],check=True)
 temporary=destination/'index.html.next';temporary.write_bytes((source/'index.html').read_bytes());os.replace(temporary,destination/'index.html')
subprocess.run(['rsync','-a',str(stage/'server/dist')+'/',str(app/'server/dist')+'/'],check=True)
environment_file=app/'server/.env';lines=environment_file.read_text().splitlines()
for key,value in {'FRANCHISE_URL':env['FRANCHISE_URL'],'RUN_FRANCHISE_CRON':'true'}.items():lines=[l for l in lines if not l.startswith(key+'=')];lines.append(key+'='+value)
environment_file.write_text('\n'.join(lines)+'\n');environment_file.chmod(0o600)
subprocess.run(['chown','-R','demo-panel:demo-panel',str(app)],check=True)
pm2=['runuser','-u','demo-panel','--','env','PATH='+env['PATH'],'PM2_HOME=/opt/demo-panel/.pm2','pm2']
subprocess.run(pm2+['restart','demo-panel-api','--update-env'],check=True)
# Reload the two existing static servers to use the extended web-server module.
subprocess.run(pm2+['restart','demo-panel-admin','demo-panel-seller'],check=True)
processes=json.loads(subprocess.check_output(pm2+['jlist'],text=True))
if not any(p['name']=='demo-panel-franchise' for p in processes):
 # The port was checked before staging; check again at the last possible point.
 import socket
 with socket.socket() as sock:sock.bind(('127.0.0.1',5114))
 processenv=dict(env,PM2_HOME='/opt/demo-panel/.pm2',PANEL='franchise',PORT='5114',HOST='127.0.0.1',API_PORT='5113')
 subprocess.run(['runuser','-u','demo-panel','--','env','PATH='+env['PATH'],'PM2_HOME=/opt/demo-panel/.pm2','PANEL=franchise','PORT=5114','HOST=127.0.0.1','API_PORT=5113','pm2','start',str(app/'deploy/web-server.mjs'),'--name','demo-panel-franchise','--cwd',str(app),'--interpreter',str(base/'runtime/node/bin/node')],env=processenv,check=True)
else:subprocess.run(pm2+['restart','demo-panel-franchise'],check=True)
subprocess.run(pm2+['save'],check=True)
host='franchise.searchcraftdigital.tech';original=nginx.read_text()
http='''
# SearchCraft franchise portal — isolated app upstream.
server {
 listen 80;
 listen [::]:80;
 server_name franchise.searchcraftdigital.tech;
 location ^~ /.well-known/acme-challenge/ { root /opt/demo-panel/acme; }
 location / { return 308 https://$host$request_uri; }
}
'''
if 'server_name '+host+';' not in original:
 nginx.write_text(original+http);subprocess.run(['nginx','-t'],check=True);subprocess.run(['systemctl','reload','nginx'],check=True)
cert=pathlib.Path('/etc/letsencrypt/live/searchcraft-franchise/fullchain.pem')
if not cert.exists():subprocess.run(['certbot','certonly','--webroot','-w',str(base/'acme'),'--cert-name','searchcraft-franchise','-d',host,'--non-interactive','--agree-tos','--register-unsafely-without-email','--deploy-hook',str(app/'deploy/renew-demo-panel.sh')],check=True)
https='''
server {
 listen 443 ssl http2;
 listen [::]:443 ssl http2;
 server_name franchise.searchcraftdigital.tech;
 ssl_certificate /etc/letsencrypt/live/searchcraft-franchise/fullchain.pem;
 ssl_certificate_key /etc/letsencrypt/live/searchcraft-franchise/privkey.pem;
 ssl_protocols TLSv1.2 TLSv1.3;
 client_max_body_size 25m;
 gzip on;
 gzip_vary on;
 gzip_min_length 1024;
 gzip_comp_level 4;
 gzip_types text/javascript application/javascript text/css application/json image/svg+xml font/ttf;
 location / {
  proxy_pass http://127.0.0.1:5114;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_read_timeout 600s;
 }
}
'''
if 'proxy_pass http://127.0.0.1:5114;' not in nginx.read_text():nginx.write_text(nginx.read_text()+https)
subprocess.run(['nginx','-t'],check=True);subprocess.run(['systemctl','reload','nginx'],check=True)
for name,digest in previous.items():
 if pathlib.Path(name).resolve()!=nginx:assert hashlib.sha256(pathlib.Path(name).read_bytes()).hexdigest()==digest,'Other site changed: '+name
print('SEARCHCRAFT_FRANCHISE_RELEASE_ACTIVATED',flush=True)
