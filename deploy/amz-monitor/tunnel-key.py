import json,hashlib,pathlib,subprocess,sys,os,pwd,base64
P=json.loads(__PAYLOAD__)
CONFIG=pathlib.Path('/etc/ssh/sshd_config.d/70-amz-monitor.conf')
KEYDIR=pathlib.Path('/home/amz_tunnel/.ssh')
KEYFILE=KEYDIR/'authorized_keys'
def require(ok,code):
    if not ok:raise RuntimeError(code)
def run(args,input=None):
    r=subprocess.run(args,input=input,capture_output=True,text=True,timeout=30)
    require(r.returncode==0,'KEY_REMOTE_COMMAND_FAILED')
    return r.stdout.strip()
def digest(text):return hashlib.sha256(text.encode()).hexdigest()
def effective(user):return run(['sshd','-T','-C','user='+user+',host=localhost,addr=127.0.0.1'])
def state():
    require(CONFIG.is_file() and not CONFIG.is_symlink(),'SSH_CONFIG_PATH_UNEXPECTED')
    require(not KEYDIR.is_symlink() and not KEYFILE.is_symlink(),'SSH_KEY_SYMLINK_UNEXPECTED')
    account=pwd.getpwnam('amz_tunnel')
    require(account.pw_dir=='/home/amz_tunnel' and account.pw_shell=='/usr/sbin/nologin','TUNNEL_ACCOUNT_CHANGED')
    d=json.loads(run(['docker','inspect','yfn-postgres']))[0]
    return {'configSha256':digest(CONFIG.read_text()),'authorizedKeysSha256':digest(KEYFILE.read_text() if KEYFILE.exists() else ''),'adminPolicySha256':digest(effective('ubuntu')),'databaseStartedAt':d['State']['StartedAt'],'databasePorts':d['NetworkSettings']['Ports'],'sshMainPid':run(['systemctl','show','ssh','--property=MainPID','--value'])}
def main():
    require(hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()==P['fingerprint'],'HOST_IDENTITY_CHANGED')
    parts=P['publicKey'].split();require(len(parts)==3 and parts[0]=='ssh-ed25519','KEY_FORMAT_INVALID')
    raw=base64.b64decode(parts[1],validate=True)
    keyfp='SHA256:'+base64.b64encode(hashlib.sha256(raw).digest()).decode().rstrip('=')
    current=state()
    if P['mode']=='preflight':
        policy=effective('amz_tunnel').splitlines()
        require('authenticationmethods password' in policy,'TUNNEL_AUTH_BASELINE_CHANGED')
        require(not KEYFILE.exists() or not KEYFILE.read_text().strip(),'AUTHORIZED_KEYS_ALREADY_PRESENT')
        print(json.dumps({'ok':True,**current,'publicKeyFingerprint':keyfp,'writes':0}));return
    require(P['mode']=='apply','UNKNOWN_KEY_STEP')
    before=P['baseline'];require(before['ok'] and all(before[k]==v for k,v in current.items()),'KEY_BASELINE_CHANGED')
    original=CONFIG.read_text();oldkeys=KEYFILE.read_text() if KEYFILE.exists() else None
    require(original.count('    AuthenticationMethods password\n')==1 and original.count('    PasswordAuthentication yes\n')==1,'SSH_AUTH_CONFIG_UNEXPECTED')
    updated=original.replace('    PasswordAuthentication yes\n','    PasswordAuthentication no\n    PubkeyAuthentication yes\n    KbdInteractiveAuthentication no\n').replace('    AuthenticationMethods password\n','    AuthenticationMethods publickey\n')
    backup=pathlib.Path('/opt/yfn-workbench/shared/private/amz-monitor/key-auth-before.json')
    require(not backup.exists(),'KEY_BACKUP_EXISTS_RECONCILE')
    fd=os.open(str(backup),os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w') as f:json.dump({'config':original,'authorizedKeys':oldkeys},f)
    account=pwd.getpwnam('amz_tunnel');KEYDIR.mkdir(mode=0o700,exist_ok=True)
    os.chown(KEYDIR,account.pw_uid,account.pw_gid);os.chmod(KEYDIR,0o700)
    line='restrict,port-forwarding,permitopen="127.0.0.1:5432" '+P['publicKey']+'\n'
    try:
        KEYFILE.write_text(line);os.chown(KEYFILE,account.pw_uid,account.pw_gid);os.chmod(KEYFILE,0o600)
        CONFIG.write_text(updated);run(['sshd','-t'])
        policy=effective('amz_tunnel').splitlines()
        required=['authenticationmethods publickey','pubkeyauthentication yes','passwordauthentication no','kbdinteractiveauthentication no','allowtcpforwarding local','permitopen 127.0.0.1:5432','permitlisten none','maxsessions 0','permittty no','allowagentforwarding no','x11forwarding no','allowstreamlocalforwarding no']
        require(all(x in policy for x in required),'KEY_EFFECTIVE_POLICY_MISMATCH')
        require(digest(effective('ubuntu'))==before['adminPolicySha256'],'ADMIN_SSH_POLICY_CHANGED')
        fingerprint=run(['ssh-keygen','-lf',str(KEYFILE),'-E','sha256']).split()[1]
        require(fingerprint==keyfp,'INSTALLED_KEY_FINGERPRINT_MISMATCH')
        run(['systemctl','reload','ssh'])
        after=state()
        require(after['databaseStartedAt']==before['databaseStartedAt'] and after['databasePorts']==before['databasePorts'],'DATABASE_BASELINE_CHANGED')
        require(after['sshMainPid']==before['sshMainPid'],'SSH_MAIN_PID_CHANGED')
        require(KEYFILE.read_text()==line,'AUTHORIZED_KEY_CONTENT_CHANGED')
        print(json.dumps({'ok':True,'user':'amz_tunnel','publicKeyFingerprint':keyfp,'keyFileMode':oct(KEYFILE.stat().st_mode & 0o777),'keyDirectoryMode':oct(KEYDIR.stat().st_mode & 0o777),'effectivePolicy':required,'adminPolicyUnchanged':True,'sshReloaded':True,'sshMainPidUnchanged':True,'databaseUnchanged':True,'collectorPrivateKeyTested':False,'configImported':False,'collectionStarted':False}))
    except Exception:
        CONFIG.write_text(original)
        if oldkeys is None:KEYFILE.unlink(missing_ok=True)
        else:KEYFILE.write_text(oldkeys)
        run(['sshd','-t']);run(['systemctl','reload','ssh'])
        raise
try:main()
except Exception as e:
    print(str(e) if isinstance(e,RuntimeError) else 'KEY_REMOTE_FAILED_REDACTED_RECONCILE',file=sys.stderr);sys.exit(1)
