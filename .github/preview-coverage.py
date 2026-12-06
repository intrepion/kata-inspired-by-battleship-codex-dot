"""Opt-in coverage for the exact, documented Python preview entry point."""
from contextlib import closing
from http.client import HTTPConnection
import hashlib
import http.server
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
from threading import Thread

ROOT = Path(__file__).resolve().parents[1]
WHEEL_SHA256 = '2016745cb3ba554469d02819d78958b571792bb68e31302610e898f80dd3a573'
HAS_MAIN_GUARD = False


def run_preview(wheel):
    if hashlib.sha256(wheel.read_bytes()).hexdigest() != WHEEL_SHA256:
        raise SystemExit('Expected the pinned coverage 7.13.1 universal wheel.')
    sys.path.insert(0, str(wheel))
    from coverage import Coverage

    with tempfile.TemporaryDirectory(prefix='kata-preview-coverage-') as temp:
        scratch = Path(temp)
        entry = scratch / 'server.py'
        page = scratch / 'index.html'
        shutil.copyfile(ROOT / 'server.py', entry)
        shutil.copyfile(ROOT / 'index.html', page)
        code = r"""
import http.server, runpy, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from coverage import Coverage

class Bounded(http.server.ThreadingHTTPServer):
    daemon_threads = False

    def serve_forever(self):
        assert self.server_address[0] == '127.0.0.1'
        print(f'BOUND {self.server_port}', flush=True)
        self.timeout = 3
        try:
            for _ in range(3):
                self.handle_request()
        finally:
            self.server_close()

http.server.ThreadingHTTPServer = Bounded
entry = Path(sys.argv[2])
coverage = Coverage(branch=True, include=[str(entry)], concurrency=['thread'],
                    config_file=False, data_file=None)
with coverage.collect():
    if sys.argv[3] == 'True':
        runpy.run_path(str(entry), run_name='preview_module')
    runpy.run_path(str(entry), run_name='__main__')
coverage.json_report(outfile=sys.argv[4])
"""
        report = scratch / 'preview.json'
        args = [sys.executable, '-IB', '-c', code, str(wheel), str(entry),
                str(HAS_MAIN_GUARD), str(report)]
        with subprocess.Popen(args, cwd=scratch, env={**os.environ, 'PORT': '0'},
                              stdout=subprocess.PIPE, text=True) as proc:
            results = []

            def check():
                try:
                    for line in proc.stdout:
                        if line.startswith('BOUND '):
                            port = int(line.split()[1])
                            break
                    else:
                        raise RuntimeError('Preview failed to bind.')
                    for method, url, expected in [
                        ('GET', '/', 200), ('HEAD', '/index.html', 200),
                        ('GET', '/missing-fixture.txt', 404),
                    ]:
                        with closing(HTTPConnection('127.0.0.1', port, timeout=3)) as conn:
                            conn.request(method, url)
                            resp = conn.getresponse()
                            body = resp.read()
                            assert resp.status == expected
                            if HAS_MAIN_GUARD:
                                assert resp.getheader('Cache-Control') == 'no-store'
                            if method == 'HEAD':
                                assert not body
                            elif expected == 200:
                                assert body == page.read_bytes()
                except Exception as error:
                    results.append(error)

            worker = Thread(target=check, daemon=True)
            worker.start()
            try:
                worker.join(timeout=12)
                if worker.is_alive():
                    raise TimeoutError('Preview requests did not finish.')
                if results:
                    raise results[0]
                if proc.wait(timeout=4) != 0:
                    raise RuntimeError('Preview did not finish cleanly.')
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait(timeout=4)

        metrics = json.loads(report.read_text())
        assert len(metrics['files']) == 1 and metrics['meta']['branch_coverage']
        ratios = metrics['totals']
        print(f"server.py lines: {ratios['covered_lines']}/{ratios['num_statements']}")
        if ratios['num_branches']:
            print(f"server.py branches: {ratios['covered_branches']}/{ratios['num_branches']}")
        else:
            print('server.py branches: N/A (no measurable branches)')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: python3 .github/preview-coverage.py COVERAGE_WHEEL')
    run_preview(Path(sys.argv[1]).resolve(strict=True))
