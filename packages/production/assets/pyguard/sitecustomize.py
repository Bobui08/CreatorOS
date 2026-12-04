# WR-01.A4.R1 CR-A4-02 offline TTS guard (WR-owned; LumReels is not modified).
#
# WR prepends this directory to PYTHONPATH for every LumReels render, so every Python process LumReels starts
# (hasPyModule probes, tts_kokoro.py, `python -m edge_tts`) imports it at startup through the `site` module.
#
#  (a) sys.addaudithook: socket.connect / socket.sendto / socket.getaddrinfo / gethostbyname* to any NON-loopback target
#      raise PermissionError BEFORE the operation (no DNS lookup, no packet). Each denial is appended to
#      $WR_PYGUARD_LOG_DIR/denied.log. Audit hooks cannot be removed once added.
#  (b) a sys.meta_path finder refuses `edge_tts` (network TTS) and `gtts`, so importlib.util.find_spec('edge_tts') raises
#      and `python -m edge_tts` exits non-zero. Refusals are logged as denials too.
#  (c) HF_HUB_OFFLINE / TRANSFORMERS_OFFLINE / HF_DATASETS_OFFLINE are forced (hygiene only; (a) is the enforcement).
#  Every process that loads the guard appends one line to $WR_PYGUARD_LOG_DIR/loaded.log (WR verifies it).
#
# Residual (documented): same-OS-user trust; Python-level sockets only (native code calling WinSock/libc directly, or a
# Python started with -I/-E/-S, is not covered: WR verifies the marker for the processes that did the TTS work).
import sys
import os
import json
import ipaddress

_LOG_DIR = os.environ.get('WR_PYGUARD_LOG_DIR') or ''
_BLOCKED_MODULES = {'edge_tts', 'gtts'}
for _m in (os.environ.get('WR_PYGUARD_EXTRA_BLOCK') or '').split(','):  # tests may only ADD blocked modules
    if _m.strip():
        _BLOCKED_MODULES.add(_m.strip())

for _k in ('HF_HUB_OFFLINE', 'TRANSFORMERS_OFFLINE', 'HF_DATASETS_OFFLINE'):
    os.environ[_k] = '1'


def _append(name, rec):
    if not _LOG_DIR:
        return
    try:
        with open(os.path.join(_LOG_DIR, name), 'a', encoding='utf-8') as f:
            f.write(json.dumps(rec) + '\n')
    except Exception:
        pass


def _is_loopback_host(host):
    if host is None:
        return True  # passive / AF_UNSPEC bind lookups
    if isinstance(host, bytes):
        try:
            host = host.decode('ascii')
        except Exception:
            return False
    if not isinstance(host, str):
        return False
    h = host.strip().lower().strip('[]')
    if h in ('', 'localhost'):
        return True
    if '%' in h:
        h = h.split('%', 1)[0]
    try:
        return ipaddress.ip_address(h).is_loopback
    except ValueError:
        return False  # any other host name: no DNS from a render


def _deny(event, target):
    _append('denied.log', {'pid': os.getpid(), 'event': event, 'target': str(target)[:200]})
    raise PermissionError('WR offline guard: network egress denied (%s %s)' % (event, str(target)[:120]))


def _hook(event, args):
    if not event.startswith('socket.'):
        return
    if event in ('socket.connect', 'socket.sendto', 'socket.sendmsg'):
        addr = args[1] if len(args) > 1 else None
        if isinstance(addr, (str, bytes)):
            return  # AF_UNIX path
        if isinstance(addr, tuple) and addr and _is_loopback_host(addr[0]):
            return
        _deny(event, addr)
    elif event == 'socket.getaddrinfo':
        if not _is_loopback_host(args[0] if args else None):
            _deny(event, args[0])
    elif event in ('socket.gethostbyname', 'socket.gethostbyname_ex', 'socket.gethostbyaddr', 'socket.getnameinfo'):
        target = args[0] if args else None
        if isinstance(target, tuple):
            target = target[0] if target else None
        if not _is_loopback_host(target):
            _deny(event, target)


class _BlockNetworkTts:
    """Meta-path finder: network TTS modules cannot be found or imported."""

    def find_spec(self, name, path=None, target=None):
        root = name.split('.', 1)[0]
        if root in _BLOCKED_MODULES:
            _append('denied.log', {'pid': os.getpid(), 'event': 'import', 'target': name})
            raise ModuleNotFoundError('WR offline guard: module %r is blocked (network TTS)' % name, name=name)
        return None


sys.addaudithook(_hook)
sys.meta_path.insert(0, _BlockNetworkTts())
_append('loaded.log', {'pid': os.getpid(), 'guard': 'wr-pyguard/1', 'argv0': (getattr(sys, 'argv', None) or [''])[0][-80:]})
