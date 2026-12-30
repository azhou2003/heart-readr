import json
import os
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from worker.main import Controls, input_chunks


class ReaderTests(unittest.TestCase):
    def test_pipe_long_lines_mixed_endings_and_eof(self):
        with tempfile.TemporaryDirectory() as root:
            request = json.dumps({"action": "history", "root": root, "padding": "a" * 150000})
            result = subprocess.run(
                [sys.executable, "-m", "worker.main", "--serve"],
                input=(request + "\r\n" + request + "\n" + request).encode(),
                capture_output=True, timeout=20, check=True,
            )
            self.assertEqual([json.loads(line) for line in result.stdout.splitlines()],
                             [{"result": []}] * 3)

    def test_fragmented_controls_and_read_failure(self):
        def chunks(fd):
            yield b'{"runToken":1,"stop":true}\r\n{"run'
            yield b'Token":2,"sample":7}\n{"runToken":2,"stop":true}\n'
            raise OSError("failed to read")

        with patch("worker.main.threading.Thread"):
            controls = Controls()
        with patch("worker.main.input_chunks", chunks), patch("worker.main.sys.stdin"):
            controls.read()
        controls.run_token = 2
        self.assertEqual(controls.receive_control(blocking=True)["sample"], 7)
        self.assertTrue(controls.stop_requested())
        with self.assertRaisesRegex(RuntimeError, "failed to read"):
            controls.receive_control(blocking=True)
        self.assertIsNone(controls.receive(blocking=False))

    @unittest.skipUnless(os.name == "nt", "Windows pipe polling")
    def test_idle_wait_and_disconnect(self):
        read, write = os.pipe()
        try:
            with patch("_winapi.PeekNamedPipe", side_effect=[(0, 0), BrokenPipeError()]), \
                    patch("worker.main.sleep") as wait, patch("worker.main.os.read") as consume:
                self.assertEqual(list(input_chunks(read)), [])
                wait.assert_called_once_with(.02)
                consume.assert_not_called()
        finally:
            os.close(read)
            os.close(write)
