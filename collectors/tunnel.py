"""Task-scoped B -> A SSH forwarding. The private key never leaves Qinglong."""
from contextlib import contextmanager
import json
from pathlib import Path
import socket
import struct
import subprocess
import time
import ctypes
import os
import signal
import sys


def _child_cleanup(parent_pid):
    # Qinglong may terminate the Python parent without executing finally.
    if sys.platform.startswith("linux"):
        libc = ctypes.CDLL(None, use_errno=True)
        if libc.prctl(1, signal.SIGTERM, 0, 0, 0) != 0:
            raise OSError(ctypes.get_errno(), "SET_PARENT_DEATH_SIGNAL_FAILED")
        if os.getppid() != parent_pid:
            os._exit(1)


@contextmanager
def postgres_tunnel(config_path, local_port=15432):
    if type(local_port) is not int or not 1024 <= local_port <= 65535:
        raise ValueError('INVALID_TUNNEL_PORT')
    folder = Path(config_path).resolve().parent
    config = json.loads(Path(config_path).read_text())
    command = ['ssh', '-N', '-T', '-F', '/dev/null', '-i', str(folder / 'postgres_tunnel_ed25519'),
               '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=yes',
               '-o', f'UserKnownHostsFile={folder / "known_hosts"}', '-o', 'GlobalKnownHostsFile=/dev/null',
               '-o', 'HostKeyAlgorithms=ssh-ed25519', '-o', 'PasswordAuthentication=no',
               '-o', 'KbdInteractiveAuthentication=no', '-o', 'ExitOnForwardFailure=yes',
               '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=2',
               '-L', f'127.0.0.1:{local_port}:127.0.0.1:5432', '-p', str(config['port']),
               '-l', 'yfn_tunnel', config['host']]
    with socket.socket() as port:
        port.bind(('127.0.0.1', local_port))
    log_name = 'tunnel.log' if local_port == 15432 else f'tunnel-{local_port}.log'
    with (folder / log_name).open('w') as log:
        parent_pid = os.getpid()
        process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=log,
                                   preexec_fn=lambda: _child_cleanup(parent_pid))
        try:
            deadline = time.monotonic() + 18
            ready = False
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    break
                try:
                    with socket.create_connection(('127.0.0.1', local_port), timeout=1) as connection:
                        connection.settimeout(3)
                        connection.sendall(struct.pack('!II', 8, 80877103))
                        ready = connection.recv(1) in (b'N', b'S')
                        break
                except ConnectionRefusedError:
                    time.sleep(0.2)
            if not ready:
                raise RuntimeError('TUNNEL_UNAVAILABLE')
            yield
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
