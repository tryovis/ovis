"""Exercise manual database login with a real Linux terminal and synthetic values."""

import errno
import os
from pathlib import Path
import pty
import select
import subprocess
import time
import unittest


APP = Path(__file__).resolve().parent
ENV = dict(os.environ, OVIS_IMPORT_CREDENTIAL_MODE="prompt-per-import",
           ONKOSTAR_DB_PASSWORD="unused", OVIS_OMOCK_FILE="/input/missing")
CHECK = """
import assert from 'node:assert/strict';
import { dbLogin } from './dbLogin.mjs';
assert.deepEqual(dbLogin('onkostar'), {user: 'test-onko', password: 'onko-$-secret'});
if (process.env.STUDY_SYSTEM === 'UTMS_LMU')
  assert.deepEqual(dbLogin('utms'), {user: 'test-utms', password: 'utms-$-secret'});
assert.equal(dbLogin('onkostar').user, 'test-onko');
"""


class ManualLoginTest(unittest.TestCase):
    def test_terminal_input_is_hidden_and_requested_again_for_each_run(self):
        for system in ("UTMS_LMU", "TUM"):
            with self.subTest(system=system):
                env = dict(ENV, STUDY_SYSTEM=system)
                pid, terminal = pty.fork()
                if pid == 0:
                    os.chdir(APP)
                    os.execvpe("node", ["node", "--input-type=module", "-e", CHECK], env)
                output = b""
                deadline = time.monotonic() + 10

                def read():
                    if not select.select([terminal], [], [], max(0, deadline - time.monotonic()))[0]:
                        self.fail("Timed out at credential prompt")
                    try:
                        return os.read(terminal, 4096)
                    except OSError as error:
                        if error.errno != errno.EIO:
                            raise
                        return b""

                try:
                    prompts = [(b"ONKOSTAR user:", b"test-onko"), (b"ONKOSTAR password:", b"onko-$-secret")]
                    if system == "UTMS_LMU":
                        prompts.extend([(b"UTMS user:", b"test-utms"), (b"UTMS password:", b"utms-$-secret")])
                    for prompt, reply in prompts:
                        while prompt not in output:
                            chunk = read()
                            self.assertTrue(chunk, "Importer exited before prompt")
                            output += chunk
                        os.write(terminal, reply + b"\n")
                    while chunk := read():
                        output += chunk
                finally:
                    os.close(terminal)
                    _, status = os.waitpid(pid, 0)
                self.assertEqual(os.waitstatus_to_exitcode(status), 0)
                self.assertNotIn(b"$-secret", output)

    def test_unattended_runs_cannot_import(self):
        for args, expected in [(["--manual-standby"], 0), (["--once"], 1)]:
            result = subprocess.run(["sh", "import.sh", *args], cwd=APP, env=ENV,
                                    stdin=subprocess.DEVNULL, capture_output=True)
            self.assertEqual(result.returncode, expected)
            self.assertNotIn(b"Generating", result.stdout)
        result = subprocess.run(["node", "--input-type=module", "-e", CHECK], cwd=APP, env=ENV,
                                stdin=subprocess.DEVNULL, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"terminal", result.stderr)


if __name__ == "__main__":
    unittest.main()
