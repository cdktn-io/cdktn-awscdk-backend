#!/usr/bin/env python3
"""Runs a command under a pseudo-terminal, as a user at a terminal would, and exits with the command's code.

Usage: pty-drive.py [--answer y|n] [--interrupt-on REGEX] <logfile> <cmd> [args...]
  --answer        answer every "(y/n)" prompt
  --interrupt-on  type Ctrl-C once, when REGEX first appears in the output (the terminal turns it into SIGINT
                  for the foreground process group, exactly as for a person)
"""
import os, pty, re, select, sys, time

args = sys.argv[1:]
answer = interrupt = None
while args and args[0].startswith('--'):
    flag, value, args = args[0], args[1], args[2:]
    if flag == '--answer':
        answer = value
    elif flag == '--interrupt-on':
        interrupt = re.compile(value.encode())
logfile, cmd = args[0], args[1:]

pid, fd = pty.fork()
if pid == 0:
    os.execvp(cmd[0], cmd)
buf = b''
answered = 0
interrupted = False
deadline = time.time() + 1800
with open(logfile, 'wb') as log:
    while time.time() < deadline:
        r, _, _ = select.select([fd], [], [], 1.0)
        if fd not in r:
            continue
        try:
            data = os.read(fd, 65536)
        except OSError:
            break
        if not data:
            break
        log.write(data)
        log.flush()
        buf += data
        if answer and buf.count(b'(y/n)') > answered:
            answered = buf.count(b'(y/n)')
            time.sleep(0.2)
            os.write(fd, (answer + '\r').encode())
        if interrupt and not interrupted and interrupt.search(buf):
            interrupted = True
            os.write(fd, b'\x03')
            log.write(b'\n[pty-drive: sent Ctrl-C]\n')
_, status = os.waitpid(pid, 0)
sys.exit(os.waitstatus_to_exitcode(status))
