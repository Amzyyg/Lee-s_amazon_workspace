#!/usr/bin/env python3
"""Root-only source-restricted DNAT; keeps existing Docker publication unchanged."""
import fcntl
import ipaddress
import json
import pathlib
import subprocess
import sys

SOURCE = '152.53.21.58/32'
PUBLIC_PORT = '25432'
CHAIN = 'HERMES-PG'
TAG = 'hermes-pg-access-v1'
STATE = pathlib.Path('/opt/yfn-data/private/hermes-reader/network-state.json')


def run(args, required=True):
    r = subprocess.run(args, text=True, capture_output=True, timeout=25)
    if required and r.returncode:
        raise RuntimeError('COMMAND_FAILED_' + args[0])
    return r


def ipt(table, args, required=True):
    return run(['iptables', '-w', '5', '-t', table] + args, required)


def delete_rule(table, chain, spec):
    for _ in range(8):
        if ipt(table, ['-C', chain] + spec, False).returncode:
            return
        ipt(table, ['-D', chain] + spec)
    raise RuntimeError('TOO_MANY_DUPLICATE_RULES')


def specs(state):
    nat = ['-i', state['interface'], '-d', state['host_ip'] + '/32', '-s', SOURCE,
           '-p', 'tcp', '--dport', PUBLIC_PORT, '-m', 'comment', '--comment', TAG,
           '-j', 'DNAT', '--to-destination', state['container_ip'] + ':5432']
    forward = ['-i', state['interface'], '-d', state['container_ip'] + '/32',
               '-p', 'tcp', '--dport', '5432', '-m', 'conntrack',
               '--ctorigdst', state['host_ip'], '--ctorigdstport', PUBLIC_PORT,
               '--ctdir', 'ORIGINAL', '-m', 'comment', '--comment', TAG, '-j', CHAIN]
    host = ['-p', 'tcp', '--dport', PUBLIC_PORT, '-m', 'comment', '--comment', TAG,
            '-j', 'REJECT', '--reject-with', 'tcp-reset']
    return nat, forward, host


def remove(state):
    nat, forward, host = specs(state)
    delete_rule('nat', 'PREROUTING', nat)
    delete_rule('filter', 'DOCKER-USER', forward)
    delete_rule('filter', 'INPUT', host)
    if ipt('filter', ['-S', CHAIN], False).returncode == 0:
        ipt('filter', ['-F', CHAIN])
        ipt('filter', ['-X', CHAIN])


def apply():
    meta = json.loads(run(['docker', 'inspect', 'yfn-postgres']).stdout)[0]
    if not meta['State']['Running']:
        raise RuntimeError('POSTGRES_NOT_RUNNING')
    if meta['NetworkSettings']['Ports'] != {'5432/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '5432'}]}:
        raise RuntimeError('POSTGRES_PUBLICATION_CHANGED')
    nets = meta['NetworkSettings']['Networks']
    if set(nets) != {'yfn-data_default'}:
        raise RuntimeError('POSTGRES_NETWORK_CHANGED')
    container_ip = str(ipaddress.IPv4Address(nets['yfn-data_default']['IPAddress']))
    routes = json.loads(run(['ip', '-j', 'route', 'get', '152.53.21.58']).stdout)
    if len(routes) != 1:
        raise RuntimeError('ROUTE_AMBIGUOUS')
    interface = routes[0]['dev']
    host_ip = str(ipaddress.IPv4Address(routes[0]['prefsrc']))
    if interface != 'eth0' or host_ip != '10.1.0.7':
        raise RuntimeError('HOST_NETWORK_CHANGED')
    q = "SELECT current_setting('ssl')='on' AND EXISTS(SELECT 1 FROM pg_hba_file_rules WHERE type='hostssl' AND database=ARRAY['yfn_data'] AND user_name=ARRAY['hermes_reader'] AND address='152.53.21.58' AND auth_method='scram-sha-256') AND NOT EXISTS(SELECT 1 FROM pg_hba_file_rules WHERE error IS NOT NULL);"
    ok = run(['docker', 'exec', 'yfn-postgres', 'psql', '-X', '-q', '-A', '-t', '-U', 'yfn_admin', '-d', 'yfn_data', '-c', q]).stdout.strip()
    if ok != 't':
        raise RuntimeError('TLS_HBA_NOT_READY')
    if run(['sysctl', '-n', 'net.ipv4.ip_forward']).stdout.strip() != '1':
        raise RuntimeError('IP_FORWARD_DISABLED')
    listeners = run(['ss', '-H', '-ltn', 'sport', '=', ':' + PUBLIC_PORT]).stdout.strip()
    if listeners:
        raise RuntimeError('PORT_IN_USE')
    state = {'interface': interface, 'host_ip': host_ip, 'container_ip': container_ip,
             'source': SOURCE, 'public_port': PUBLIC_PORT, 'container_id': meta['Id']}
    if STATE.exists():
        old = json.loads(STATE.read_text())
        remove(old)
    elif ipt('filter', ['-S', CHAIN], False).returncode == 0:
        raise RuntimeError('UNMANAGED_CHAIN_EXISTS')
    STATE.write_text(json.dumps(state, indent=2) + '\n')
    STATE.chmod(0o600)
    nat, forward, host = specs(state)
    try:
        ipt('filter', ['-N', CHAIN])
        ipt('filter', ['-A', CHAIN, '-s', SOURCE, '-d', container_ip + '/32', '-p', 'tcp', '--dport', '5432', '-j', 'ACCEPT'])
        ipt('filter', ['-A', CHAIN, '-j', 'DROP'])
        ipt('filter', ['-I', 'DOCKER-USER', '1'] + forward)
        ipt('filter', ['-I', 'INPUT', '1'] + host)
        # Open the only allowed source last, after guard rules are installed.
        ipt('nat', ['-I', 'PREROUTING', '1'] + nat)
        for table, chain, rule in [('nat', 'PREROUTING', nat), ('filter', 'DOCKER-USER', forward), ('filter', 'INPUT', host)]:
            ipt(table, ['-C', chain] + rule)
    except Exception:
        remove(state)
        raise
    print(json.dumps({'status': 'PASS', 'source': SOURCE, 'port': int(PUBLIC_PORT),
                      'container_id': meta['Id'], 'existing_loopback_preserved': True}))


if __name__ == '__main__':
    if len(sys.argv) != 2 or sys.argv[1] not in ('apply', 'remove'):
        raise SystemExit('EXPECTED_APPLY_OR_REMOVE')
    with open('/run/lock/hermes-pg-access.lock', 'w') as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        if sys.argv[1] == 'apply':
            apply()
        elif STATE.exists():
            remove(json.loads(STATE.read_text()))
