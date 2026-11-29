"""Synthetic-only regression checks for the staging import transaction."""
import argparse
import copy
from contextlib import closing
import importlib.util
from pathlib import Path
import sqlite3
import sys
import json
from tempfile import TemporaryDirectory

# Reading the importer during this test must not produce files in the source tree.
sys.dont_write_bytecode = True
root = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('legacy_importer', root / 'tools' / 'import_legacy.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def check_refresh(target):
    row_id = module.stable_id('synthetic.xls', 'Synthetic', 1)
    index = {
        'schemaVersion': 1, 'sourceRoot': 'synthetic-only', 'generatedAt': '2026-01-01',
        'policy': {'financialPosting': False}, 'summary': {}, 'issues': [], 'candidates': [],
        'files': [{'id': 'f1', 'relativePath': 'synthetic.xls', 'name': 'synthetic.xls', 'extension': '.xls',
                   'size': 123, 'sha256': 'a' * 64, 'modifiedAt': '2026-01-01', 'category': 'daily_register',
                   'period': {'year': 2026, 'month': 1}, 'status': 'review_required',
                   'sheets': [{'id': 's1', 'name': 'Synthetic', 'rowCount': 1, 'columnCount': 1,
                               'nonEmptyRowCount': 1, 'classification': 'daily_register', 'headers': [],
                               'rows': [{'sourceId': row_id, 'row': 1, 'cells': [{'column': 1, 'address': 'A1', 'value': 'synthetic-A', 'type': 'text'}]}]}]}]
    }
    module.write_sqlite(index, target)
    with closing(sqlite3.connect(target)) as connection:
        connection.execute('INSERT INTO review_decisions VALUES(?,?,?,?,?,?)', (row_id, 'a' * 64, 'confirmed', 'synthetic review', 'test-only', '2026-01-01'))
        connection.commit()
        module.write_sqlite(index, target)
        assert connection.execute('SELECT count(*) FROM review_decisions').fetchone()[0] == 1
        changed = copy.deepcopy(index)
        changed['files'][0]['sha256'] = 'b' * 64
        changed['files'][0]['sheets'][0]['rows'][0]['cells'][0]['value'] = 'synthetic-B'
        index_file = target.with_suffix('.json')
        module.atomic_json(index_file, index)
        unchanged = copy.deepcopy(index)
        unchanged['generatedAt'] = '2026-10-13'
        assert module.archive_previous_index(index_file, unchanged) is None
        archived = module.archive_previous_index(index_file, changed)
        assert archived and archived.exists()
        assert json.loads(archived.read_text(encoding='utf-8'))['files'][0]['sha256'] == 'a' * 64
        assert json.loads(archived.read_text(encoding='utf-8'))['files'][0]['sheets'][0]['rows'][0]['cells'][0]['value'] == 'synthetic-A'
        assert module.archive_previous_index(index_file, changed) == archived
        assert len(list(archived.parent.glob('legacy-*.json'))) == 1
        module.atomic_json(index_file, changed)
        assert module.archive_previous_index(index_file, changed) is None
        module.write_sqlite(changed, target)
        assert connection.execute('SELECT source_id FROM rows').fetchone()[0] == row_id
        assert connection.execute('SELECT source_sha256 FROM review_decisions').fetchone()[0] == 'a' * 64
        assert connection.execute('SELECT count(*) FROM review_decisions d JOIN rows r ON r.source_id=d.source_id JOIN files f ON f.id=r.file_id WHERE d.source_sha256=f.sha256').fetchone()[0] == 0
        broken = copy.deepcopy(changed)
        broken['files'][0]['sha256'] = 'c' * 64
        broken['files'][0]['sheets'][0]['rows'].append(copy.deepcopy(broken['files'][0]['sheets'][0]['rows'][0]))
        try:
            module.write_sqlite(broken, target)
        except sqlite3.IntegrityError:
            pass
        else:
            raise AssertionError('A duplicated source row unexpectedly succeeded')
        assert connection.execute('SELECT sha256 FROM files').fetchone()[0] == 'b' * 64
        assert connection.execute('SELECT count(*) FROM rows').fetchone()[0] == 1
        assert connection.execute('SELECT count(*) FROM review_decisions').fetchone()[0] == 1
        assert connection.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('target', type=Path, nargs='?', help='Optional new database inside an isolated test directory.')
    target = parser.parse_args().target
    if target is None:
        with TemporaryDirectory(prefix='rhg-restore-test-') as directory:
            check_refresh(Path(directory) / 'synthetic-legacy.sqlite')
    else:
        target = target.resolve()
        if target.name != 'synthetic-legacy.sqlite' or not target.parent.name.startswith('rhg-restore-test-'):
            parser.error('Choose synthetic-legacy.sqlite in a new rhg-restore-test- directory.')
        if not target.parent.is_dir() or any(target.parent.iterdir()):
            parser.error('The explicit test directory must exist and be empty.')
        check_refresh(target)
    print('PASS: stable source IDs; historical decisions preserved; changed hashes invalidate review; failing refresh fully rolls back.')


if __name__ == '__main__':
    main()
