"""将指定目录内的教学样表编入历史资料索引，供演示系统查看和人工核对。"""
from __future__ import annotations

import argparse
import collections
import datetime as dt
from decimal import Decimal
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import sqlite3
import struct
import sys
import tempfile
import zipfile
import xml.etree.ElementTree as ET

SCHEMA_VERSION = 1
DATE_PATTERN = re.compile(r'(?<!\d)((?:19|20)\d{2}|2[0-9])[.年/\-](\d{1,2})[.月/\-](\d{1,2})(?:日)?(?!\d)')


def dumps(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)


def stable_id(*parts):
    return hashlib.sha256('\x1f'.join(str(p) for p in parts).encode('utf-8')).hexdigest()[:24]


def sha256_file(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def column_name(column):
    result = ''
    while column:
        column, remainder = divmod(column - 1, 26)
        result = chr(65 + remainder) + result
    return result


def scalar(value):
    if isinstance(value, (dt.datetime, dt.date, dt.time)):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


def date_values(value):
    if not isinstance(value, str):
        return []
    dates = []
    for match in DATE_PATTERN.finditer(value):
        year, month, day = map(int, match.groups())
        year += 2000 if year < 100 else 0
        try:
            dates.append(dt.date(year, month, day).isoformat())
        except ValueError:
            pass
    return dates


def period_from_path(relative_path):
    years = re.findall(r'(20\d{2})年各月报表', relative_path)
    filename = relative_path.rsplit('/', 1)[-1]
    name_year = re.search(r'(20\d{2})年', filename)
    month = re.search(r'(\d{1,2})月', filename)
    return {'year': int(name_year.group(1)) if name_year else int(years[-1]) if years else None,
            'month': int(month.group(1)) if month else None,
            'basis': 'filename_or_parent_folder_unverified'}


def classification(relative_path):
    if '来客登记表/' in relative_path or '每日登记表/' in relative_path:
        return 'daily_register'
    if '顾客每日项目登记表' in relative_path:
        return 'customer_projects'
    if '四日表' in relative_path:
        return 'customer_anniversaries'
    if relative_path.endswith(('.docx', '.pptx')):
        return 'business_document'
    if re.search(r'\d{1,2}月\s*\.(xls|xlsx)$', relative_path):
        return 'monthly_report'
    return 'other_spreadsheet'


def xls_formulas(book, sheet_index):
    """Keep BIFF tokens and mark saved results unverified. No recalculation occurs."""
    formulas = {}
    if book.biff_version != 80 or book.mem is None:
        return formulas
    position = book._sh_abs_posn[sheet_index]
    memory = book.mem
    while position + 4 <= len(memory):
        code, length = struct.unpack_from('<HH', memory, position)
        position += 4
        record = memory[position:position + length]
        position += length
        if code == 0x000A:
            break
        if code == 0x0006 and len(record) >= 22:
            row, col = struct.unpack_from('<HH', record, 0)
            token_length = struct.unpack_from('<H', record, 20)[0]
            formulas[(row, col)] = bytes(record[22:22 + token_length]).hex()
    return formulas


def read_xls(path):
    import xlrd
    book = xlrd.open_workbook(str(path), formatting_info=True, on_demand=True)
    sheets = []
    type_names = {0: 'blank', 1: 'text', 2: 'number', 3: 'date', 4: 'boolean', 5: 'error', 6: 'blank'}
    try:
        for index in range(book.nsheets):
            sheet = book.sheet_by_index(index)
            formulas = xls_formulas(book, index)
            rows = []
            for r in range(sheet.nrows):
                cells = []
                for c in range(sheet.ncols):
                    cell = sheet.cell(r, c)
                    formula = formulas.get((r, c))
                    if cell.value in ('', None) and formula is None:
                        continue
                    value = cell.value
                    extra = {}
                    if cell.ctype == xlrd.XL_CELL_DATE:
                        extra['excelSerial'] = value
                        try:
                            value = xlrd.xldate_as_datetime(value, book.datemode).isoformat()
                        except Exception:
                            extra['dateConversionFailed'] = True
                    if cell.ctype == xlrd.XL_CELL_ERROR:
                        value = xlrd.error_text_from_code.get(value, str(value))
                    item = {'column': c + 1, 'address': f'{column_name(c + 1)}{r + 1}',
                            'value': scalar(value), 'type': type_names.get(cell.ctype, 'unknown'), **extra}
                    if formula is not None:
                        item.update(formulaTokens=formula, cacheStatus='saved_unverified')
                    cells.append(item)
                if cells:
                    rows.append({'row': r + 1, 'cells': cells})
            row_lookup = {row['row']: row for row in rows}
            for (note_row, note_column), note in sheet.cell_note_map.items():
                row = row_lookup.get(note_row + 1)
                if row is None:
                    row = {'row': note_row + 1, 'cells': []}
                    rows.append(row)
                    row_lookup[note_row + 1] = row
                cell = next((item for item in row['cells'] if item['column'] == note_column + 1), None)
                if cell is None:
                    cell = {'column': note_column + 1, 'address': f'{column_name(note_column + 1)}{note_row + 1}', 'value': None, 'type': 'blank'}
                    row['cells'].append(cell)
                    row['cells'].sort(key=lambda item: item['column'])
                cell['note'] = {'text': note.text, 'author': note.author}
            rows.sort(key=lambda item: item['row'])
            sheets.append({'name': sheet.name, 'rowCount': sheet.nrows, 'columnCount': sheet.ncols,
                           'hidden': bool(sheet.visibility), 'rows': rows,
                           'mergedRanges': [[a + 1, b, c + 1, d] for a, b, c, d in sheet.merged_cells],
                           'formulaRepresentation': 'BIFF8_tokens_hex_saved_cache_not_recalculated'})
    finally:
        book.release_resources()
    return sheets


def read_xlsx(path):
    import openpyxl
    formulas_book = openpyxl.load_workbook(path, read_only=True, data_only=False)
    values_book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    sheets = []
    try:
        for sheet in formulas_book.worksheets:
            values_sheet = values_book[sheet.title]
            rows = []
            for row_number, (raw_row, value_row) in enumerate(zip(sheet.iter_rows(), values_sheet.iter_rows()), 1):
                cells = []
                for cell, cached in zip(raw_row, value_row):
                    if cell.value is None:
                        continue
                    value = cached.value if cell.data_type == 'f' else cell.value
                    item = {'column': cell.column, 'address': cell.coordinate, 'value': scalar(value),
                            'type': 'error' if cached.data_type == 'e' else 'date' if isinstance(value, (dt.date, dt.datetime))
                            else 'boolean' if isinstance(value, bool) else 'number' if isinstance(value, (float, int))
                            else 'blank' if value is None else 'text'}
                    if cell.data_type == 'f':
                        item.update(formula=str(cell.value), cacheStatus='missing' if value is None else 'saved_unverified')
                    cells.append(item)
                if cells:
                    rows.append({'row': row_number, 'cells': cells})
            sheets.append({'name': sheet.title, 'rowCount': sheet.max_row, 'columnCount': sheet.max_column,
                           'hidden': sheet.sheet_state != 'visible', 'rows': rows,
                           'formulaRepresentation': 'Excel_formula_text_saved_cache_not_recalculated'})
    finally:
        formulas_book.close()
        values_book.close()
    return sheets


def read_document(path):
    sheets = []
    with zipfile.ZipFile(path) as archive:
        if path.suffix.lower() == '.docx':
            sections = [('正文', 'word/document.xml', '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}p', '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t')]
        else:
            files = sorted((n for n in archive.namelist() if re.fullmatch(r'ppt/slides/slide\d+\.xml', n)), key=lambda x: int(re.search(r'(\d+)\.xml', x).group(1)))
            sections = [(f'幻灯片{n + 1}', member, '{http://schemas.openxmlformats.org/drawingml/2006/main}p', '{http://schemas.openxmlformats.org/drawingml/2006/main}t') for n, member in enumerate(files)]
            notes = sorted((n for n in archive.namelist() if re.fullmatch(r'ppt/notesSlides/notesSlide\d+\.xml', n)), key=lambda x: int(re.search(r'(\d+)\.xml', x).group(1)))
            sections += [(f'演讲备注{n + 1}', member, '{http://schemas.openxmlformats.org/drawingml/2006/main}p', '{http://schemas.openxmlformats.org/drawingml/2006/main}t') for n, member in enumerate(notes)]
        for name, member, p_tag, t_tag in sections:
            root = ET.fromstring(archive.read(member))
            paragraphs = [''.join(t.text or '' for t in p.iter(t_tag)) for p in root.iter(p_tag)]
            rows = [{'row': index + 1, 'cells': [{'column': 1, 'address': f'P{index + 1}', 'value': text, 'type': 'text'}]}
                    for index, text in enumerate(paragraphs) if text.strip()]
            sheets.append({'name': name, 'rowCount': len(paragraphs), 'columnCount': 1, 'rows': rows,
                           'hidden': False, 'sourcePart': member, 'formulaRepresentation': 'not_applicable'})
        charts = sorted(n for n in archive.namelist() if re.fullmatch(r'ppt/charts/chart\d+\.xml', n))
        for chart_number, member in enumerate(charts, 1):
            root = ET.fromstring(archive.read(member))
            values = [(element.tag.rsplit('}', 1)[-1], element.text) for element in root.iter() if element.tag.rsplit('}', 1)[-1] in ('v', 'f', 't') and element.text]
            rows = [{'row': i + 1, 'cells': [{'column': 1, 'address': f'A{i + 1}', 'value': kind, 'type': 'text'}, {'column': 2, 'address': f'B{i + 1}', 'value': value, 'type': 'text'}]} for i, (kind, value) in enumerate(values)]
            sheets.append({'name': f'图表缓存{chart_number}', 'rowCount': len(rows), 'columnCount': 2, 'rows': rows,
                           'hidden': False, 'sourcePart': member, 'formulaRepresentation': 'chart_source_reference_and_saved_cache_not_recalculated'})
    return sheets


def add_issue(index, file, code, message, severity='warning', sheet=None, row=None, cell=None, details=None):
    issue = {'id': stable_id(file['id'], sheet, row, cell, code), 'fileId': file['id'], 'sheet': sheet,
             'row': row, 'cell': cell, 'code': code, 'severity': severity, 'message': message,
             'details': details or {}}
    if not any(existing['id'] == issue['id'] for existing in index['issues']):
        index['issues'].append(issue)


def header_rows(sheet, category):
    row_map = {r['row']: r for r in sheet['rows']}
    if category == 'monthly_report':
        limit = 3
    elif category == 'daily_register':
        limit = next((r['row'] for r in sheet['rows'][:8] if any(str(c['value']).strip() == '姓名' for c in r['cells'])), 4)
    elif category == 'customer_projects':
        limit = next((r['row'] for r in sheet['rows'][:5] if any(str(c['value']).strip() == '姓名' for c in r['cells'])), 1)
    elif category == 'customer_anniversaries':
        limit = 2
    else:
        limit = 0
    headers = [{'row': n, 'values': {str(c['column']): c['value'] for c in row_map[n]['cells']}}
               for n in range(1, limit + 1) if n in row_map]
    return headers, limit


def enrich_file(index, file):
    category = file['category']
    business_rows = 0
    formula_count = 0
    missing_cache_count = 0
    for sheet in file['sheets']:
        sheet['id'] = stable_id(file['id'], sheet['name'])
        sheet['nonEmptyRowCount'] = len(sheet['rows'])
        headers, header_end = header_rows(sheet, category)
        sheet['headers'] = headers
        sheet['classification'] = category
        fields = {}
        for header in headers:
            for column, value in header['values'].items():
                if value not in ('', None):
                    fields[int(column)] = str(value).strip()
        candidate_count = 0
        body_count = 0
        sheet_dates = []
        for row in sheet['rows']:
            row['sourceId'] = stable_id(file['relativePath'], sheet['name'], row['row'])
            cell_map = {c['column']: c for c in row['cells']}
            for cell in row['cells']:
                if 'formula' in cell or 'formulaTokens' in cell:
                    formula_count += 1
                    missing_cache_count += cell.get('cacheStatus') == 'missing'
                if cell['type'] == 'error':
                    add_issue(index, file, 'formula_or_cell_error', '源单元格包含错误值，禁止视为零或有效金额。', sheet=sheet['name'], row=row['row'], cell=cell['address'], details={'error': cell['value']})
            if row['row'] <= header_end:
                continue
            kind = None
            date_hint = None
            date_basis = None
            if category == 'daily_register':
                name_column = next((col for col, label in fields.items() if label == '姓名'), None)
                if name_column and str(cell_map.get(name_column, {}).get('value', '')).strip():
                    kind = 'visit'
                    body_count += 1
                    day_match = re.fullmatch(r'(\d{1,2})日?', sheet['name'].strip())
                    period = file['period']
                    if day_match and period['year'] and period['month']:
                        try:
                            date_hint = dt.date(period['year'], period['month'], int(day_match.group(1))).isoformat()
                            date_basis = 'filename_parent_folder_and_sheet_unverified'
                        except ValueError:
                            add_issue(index, file, 'invalid_calendar_day', '工作表日号与路径月份不能组成有效日期。', sheet=sheet['name'])
            elif category == 'customer_projects':
                name_column = next((col for col, label in fields.items() if label == '姓名'), None)
                if name_column and str(cell_map.get(name_column, {}).get('value', '')).strip():
                    kind = 'balance_snapshot' if any('余额' in x for x in fields.values()) else 'entitlement_snapshot'
                    body_count += 1
                    date_column = next((col for col, label in fields.items() if label in ('日期', '时间')), None)
                    raw_date = cell_map.get(date_column, {}).get('value') if date_column else None
                    parsed_dates = date_values(raw_date)
                    if len(parsed_dates) == 1:
                        date_hint, date_basis = parsed_dates[0], 'source_date_text_unverified_meaning'
                        sheet_dates.append(date_hint)
                    elif raw_date:
                        date_basis = 'source_date_not_normalized'
                    if kind == 'balance_snapshot':
                        balance_column = next((col for col, label in fields.items() if '余额' in label), None)
                        balance_cell = cell_map.get(balance_column)
                        if not balance_cell:
                            add_issue(index, file, 'balance_missing', '姓名行没有余额数值；空白不能转成零余额。', sheet=sheet['name'], row=row['row'])
                        elif not isinstance(balance_cell['value'], (int, float)):
                            add_issue(index, file, 'balance_text_ambiguous', '原余额为文本，可能混合算式、单位或备注；须逐笔确认，不能自动取首个数字。', sheet=sheet['name'], row=row['row'], cell=balance_cell['address'])
                        elif balance_cell['value'] < 0:
                            add_issue(index, file, 'negative_balance_unverified', '原余额为负值；须确认是否欠款、符号习惯或录入错误。', sheet=sheet['name'], row=row['row'], cell=balance_cell['address'])
            elif category == 'monthly_report':
                # Body rows are daily observations only. Totals, date labels and formula-only zeros are not activity.
                day = cell_map.get(1, {}).get('value')
                if isinstance(day, (int, float)) and 1 <= day <= 31:
                    activity = [c for c in row['cells'] if c['column'] != 1 and 'formula' not in c and 'formulaTokens' not in c and c['value'] not in (0, '', None)]
                    if activity:
                        body_count += 1
                        total_column = next((col for col, label in fields.items() if label == '合计'), None)
                        channels = [col for col, label in fields.items() if label in ('现金', '刷卡', '支付宝', '微信', '票据')]
                        total_cell = cell_map.get(total_column)
                        if total_cell and isinstance(total_cell['value'], (int, float)) and channels:
                            populated_channels = [cell_map[col] for col in channels if col in cell_map]
                            if not populated_channels and total_cell['value'] != 0:
                                add_issue(index, file, 'payment_channels_missing', '销售合计非零但全部收款渠道为空；付款方式和已收状态未填写，不能用零收款替代。', sheet=sheet['name'], row=row['row'], cell=total_cell['address'])
                            elif all(isinstance(cell['value'], (int, float)) for cell in populated_channels):
                                channel_total = sum((Decimal(str(cell['value'])) for cell in populated_channels), Decimal(0))
                                difference = channel_total - Decimal(str(total_cell['value']))
                                if abs(difference) > Decimal('0.01'):
                                    add_issue(index, file, 'sales_channel_difference', '原表销售合计与已填收款渠道合计不一致；可能为渠道漏填或口径差异，需核对原凭据。', sheet=sheet['name'], row=row['row'], cell=total_cell['address'], details={'salesCachedValue': total_cell['value'], 'populatedChannelSum': str(channel_total), 'difference': str(difference), 'blankChannelCount': len(channels) - len(populated_channels)})
                            else:
                                add_issue(index, file, 'payment_channel_text', '收款渠道单元格含文本，不能自动汇总金额。', sheet=sheet['name'], row=row['row'])
            if kind:
                raw = {}
                for column, cell in cell_map.items():
                    label = fields.get(column, column_name(column))
                    if label in raw:
                        label = f'{label} [{column_name(column)}]'
                    raw[label] = cell['value']
                index['candidates'].append({'id': row['sourceId'], 'kind': kind,
                                           'source': {'fileId': file['id'], 'relativePath': file['relativePath'], 'sheet': sheet['name'], 'row': row['row']},
                                           'dateHint': date_hint, 'dateBasis': date_basis, 'raw': raw,
                                           'reviewStatus': 'pending', 'ledgerEligible': False})
                candidate_count += 1
        sheet['candidateCount'] = candidate_count
        sheet['businessRowCount'] = body_count
        if sheet_dates:
            sheet['sourceDateRange'] = {'min': min(sheet_dates), 'max': max(sheet_dates), 'meaning': 'unverified_source_date_column'}
            if file['period']['year'] and int(max(sheet_dates)[:4]) > file['period']['year']:
                add_issue(index, file, 'snapshot_date_after_folder_year', '项目表日期晚于所在文件夹年份；此文件不是按目录年份冻结的期末快照。', sheet=sheet['name'], details={'folderYear': file['period']['year'], 'maximumSourceDate': max(sheet_dates)})
        business_rows += body_count
    file['businessRowCount'] = business_rows
    file['formulaCount'] = formula_count
    file['missingFormulaCacheCount'] = missing_cache_count
    if formula_count:
        add_issue(index, file, 'formula_cache_unverified', '已保存公式和缓存结果，未在原 Excel 引擎中重算；缓存不能作为经核对账目。', 'info', details={'formulaCount': formula_count, 'missingCacheCount': missing_cache_count})
    if missing_cache_count:
        add_issue(index, file, 'formula_cache_missing', '部分公式没有缓存结果，不能以零代替。', details={'count': missing_cache_count})
    if category in ('monthly_report', 'daily_register') and business_rows == 0:
        file['status'] = 'template_or_no_activity'
        add_issue(index, file, 'template_or_no_activity', '只识别到表头、日期、空白或公式占位；此文件不能作为当月已发生业务的证据。', 'info')
    else:
        file['status'] = 'review_required'
    if category == 'monthly_report':
        add_issue(index, file, 'distinct_financial_measures', '月报包含销售/收款渠道/耗卡等不同口径，不能相加或直接并为营业收入。', 'info')
    if category == 'daily_register' and business_rows:
        add_issue(index, file, 'date_from_path_unverified', '登记日期候选由目录年份、文件月份及工作表日号拼成；表内日期是否填写、复制遗留内容须人工核对。', 'info')
    if category == 'customer_projects':
        add_issue(index, file, 'snapshot_semantics_unverified', '项目数量、权益文字、档内余额及积分是原表快照；未确认结转时点、单位、客户身份及正负号含义，不导入正式账。')
        add_issue(index, file, 'historical_dates_in_snapshot', '项目表日期混合多个年份，不能用所在文件夹年份覆盖原日期，也不能断言所有数量均为当前剩余次数。', 'info')


def write_sqlite(index, target):
    """Atomic refresh of staging tables. Separate decisions survive all reimports."""
    connection = sqlite3.connect(target)
    try:
        connection.execute('PRAGMA foreign_keys=ON')
        connection.executescript('''
          CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,relative_path TEXT NOT NULL UNIQUE,name TEXT NOT NULL,extension TEXT NOT NULL,size_bytes INTEGER NOT NULL,sha256 TEXT NOT NULL,modified_at TEXT NOT NULL,category TEXT NOT NULL,period_year INTEGER,period_month INTEGER,status TEXT NOT NULL,metadata_json TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS sheets(id TEXT PRIMARY KEY,file_id TEXT NOT NULL REFERENCES files(id),name TEXT NOT NULL,row_count INTEGER NOT NULL,column_count INTEGER NOT NULL,nonempty_row_count INTEGER NOT NULL,classification TEXT NOT NULL,headers_json TEXT NOT NULL,metadata_json TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS rows(source_id TEXT PRIMARY KEY,file_id TEXT NOT NULL REFERENCES files(id),sheet_id TEXT NOT NULL REFERENCES sheets(id),sheet_name TEXT NOT NULL,row_number INTEGER NOT NULL,cells_json TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS issues(id TEXT PRIMARY KEY,file_id TEXT NOT NULL REFERENCES files(id),sheet_name TEXT,row_number INTEGER,cell TEXT,code TEXT NOT NULL,severity TEXT NOT NULL,message TEXT NOT NULL,details_json TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS candidates(source_id TEXT PRIMARY KEY,kind TEXT NOT NULL,file_id TEXT NOT NULL REFERENCES files(id),relative_path TEXT NOT NULL,sheet_name TEXT NOT NULL,row_number INTEGER NOT NULL,date_hint TEXT,raw_json TEXT NOT NULL,review_status TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS review_decisions(source_id TEXT PRIMARY KEY,source_sha256 TEXT NOT NULL,decision TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',reviewed_by TEXT NOT NULL,reviewed_at TEXT NOT NULL);
          CREATE INDEX IF NOT EXISTS idx_rows_sheet ON rows(sheet_id,row_number);
          CREATE INDEX IF NOT EXISTS idx_candidates_kind ON candidates(kind);
          CREATE INDEX IF NOT EXISTS idx_issues_file ON issues(file_id);
        ''')
        with connection:
            # Transaction rollback retains the previous successful import on any failure.
            for table in ('candidates', 'issues', 'rows', 'sheets', 'files', 'metadata'):
                connection.execute(f'DELETE FROM {table}')
            for key in ('schemaVersion', 'sourceRoot', 'generatedAt', 'policy', 'summary'):
                connection.execute('INSERT INTO metadata VALUES(?,?)', (key, dumps(index[key])))
            for file in index['files']:
                meta = {key: value for key, value in file.items() if key != 'sheets'}
                connection.execute('INSERT INTO files VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
                                   (file['id'], file['relativePath'], file['name'], file['extension'], file['size'], file['sha256'], file['modifiedAt'], file['category'], file['period']['year'], file['period']['month'], file['status'], dumps(meta)))
                for sheet in file['sheets']:
                    meta = {key: value for key, value in sheet.items() if key not in ('rows', 'headers')}
                    connection.execute('INSERT INTO sheets VALUES(?,?,?,?,?,?,?,?,?)', (sheet['id'], file['id'], sheet['name'], sheet['rowCount'], sheet['columnCount'], sheet['nonEmptyRowCount'], sheet['classification'], dumps(sheet['headers']), dumps(meta)))
                    connection.executemany('INSERT INTO rows VALUES(?,?,?,?,?,?)', [(row['sourceId'], file['id'], sheet['id'], sheet['name'], row['row'], dumps(row['cells'])) for row in sheet['rows']])
            connection.executemany('INSERT INTO issues VALUES(?,?,?,?,?,?,?,?,?)', [(v['id'], v['fileId'], v['sheet'], v['row'], v['cell'], v['code'], v['severity'], v['message'], dumps(v['details'])) for v in index['issues']])
            connection.executemany('INSERT INTO candidates VALUES(?,?,?,?,?,?,?,?,?)', [(v['id'], v['kind'], v['source']['fileId'], v['source']['relativePath'], v['source']['sheet'], v['source']['row'], v['dateHint'], dumps({'values': v['raw'], 'dateBasis': v['dateBasis'], 'ledgerEligible': False}), v['reviewStatus']) for v in index['candidates']])
        result = connection.execute('PRAGMA integrity_check').fetchone()[0]
        if result != 'ok':
            raise RuntimeError('SQLite integrity check failed')
        if connection.execute('PRAGMA foreign_key_check').fetchall():
            raise RuntimeError('SQLite foreign key check failed')
    finally:
        connection.close()


def atomic_json(path, value):
    handle, name = tempfile.mkstemp(prefix=path.name + '.', suffix='.tmp', dir=path.parent)
    try:
        with os.fdopen(handle, 'w', encoding='utf-8') as stream:
            json.dump(value, stream, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def archive_previous_index(output, new_index):
    """Keep immutable source evidence before an in-place staging refresh."""
    if not output.exists():
        return None
    previous = json.loads(output.read_text(encoding='utf-8'))

    def fingerprint(value):
        content = {key: val for key, val in value.items() if key != 'generatedAt'}
        canonical = json.dumps(content, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)
        return hashlib.sha256(canonical.encode('utf-8')).hexdigest()

    old_hash = fingerprint(previous)
    if old_hash == fingerprint(new_index):
        return None
    archive_dir = output.parent / 'history'
    archive_dir.mkdir(exist_ok=True)
    archive = archive_dir / ('legacy-' + old_hash + '.json')
    if archive.exists():
        if fingerprint(json.loads(archive.read_text(encoding='utf-8'))) != old_hash:
            raise RuntimeError('An existing historical source snapshot failed its content check.')
    else:
        atomic_json(archive, previous)
    return archive


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True, help='仅含虚构样表的输入目录')
    parser.add_argument('--output-dir', type=Path, required=True, help='演示服务器使用的数据目录')
    args = parser.parse_args()
    source = args.source.resolve()
    if not source.is_dir():
        parser.error('找不到样表目录，请先生成虚构样表。')
    out_dir = args.output_dir.resolve()
    if source == out_dir or source in out_dir.parents or out_dir in source.parents:
        parser.error('样表目录和输出目录必须独立，不能互相包含。')
    output = out_dir / 'legacy-index.json'
    database = out_dir / 'legacy.sqlite'
    index = {'schemaVersion': SCHEMA_VERSION, 'sourceRoot': '.',
             'generatedAt': dt.datetime.now(dt.timezone.utc).isoformat(),
             'policy': {'status': 'review_only', 'financialPosting': False, 'sourceReadOnly': True,
                        'dateInferenceRequiresReview': True, 'customerNamesAreNotUniqueIds': True},
             'summary': {}, 'files': [], 'issues': [], 'candidates': []}
    initial = {}
    paths = sorted((p for p in source.rglob('*') if p.is_file()), key=lambda p: p.relative_to(source).as_posix())
    if not paths:
        parser.error('样表目录为空，请先生成虚构样表。')
    for extension, dependency in (('.xls', 'xlrd'), ('.xlsx', 'openpyxl')):
        if any(p.suffix.lower() == extension for p in paths) and importlib.util.find_spec(dependency) is None:
            parser.error(f'Required read-only parser {dependency} is missing; the previous index has not been replaced.')
    for path in paths:
        relative = path.relative_to(source).as_posix()
        stat = path.stat()
        digest = sha256_file(path)
        initial[relative] = (stat.st_size, stat.st_mtime_ns, digest)
        file = {'id': stable_id(relative), 'relativePath': relative, 'name': path.name,
                'extension': path.suffix.lower(), 'size': stat.st_size, 'sha256': digest,
                'modifiedAt': dt.datetime.fromtimestamp(stat.st_mtime, dt.timezone.utc).isoformat(),
                'category': classification(relative), 'period': period_from_path(relative), 'status': 'pending', 'sheets': []}
        try:
            if file['extension'] == '.xls':
                file['sheets'] = read_xls(path)
            elif file['extension'] == '.xlsx':
                file['sheets'] = read_xlsx(path)
            elif file['extension'] in ('.docx', '.pptx'):
                file['sheets'] = read_document(path)
                with zipfile.ZipFile(path) as package:
                    file['mediaPartCount'] = len([name for name in package.namelist() if '/media/' in name])
                    file['embeddedPartCount'] = len([name for name in package.namelist() if '/embeddings/' in name and not name.endswith('/')])
                if file['mediaPartCount']:
                    add_issue(index, file, 'embedded_media_requires_visual_review', '已提取可读文字、演讲备注与图表缓存；内嵌图片/媒体尚未逐张识别，不得声称图像内容已核对。', 'info', details={'mediaPartCount': file['mediaPartCount'], 'embeddedPartCount': file['embeddedPartCount']})
            else:
                file['status'] = 'unsupported'
                add_issue(index, file, 'unsupported_format', '已登记文件，尚未解析该格式。')
            if file['status'] != 'unsupported':
                enrich_file(index, file)
        except Exception as error:
            file['status'] = 'parse_error'
            add_issue(index, file, 'parse_error', '教学样表解析失败，请检查格式后重试。', 'error', details={'exceptionType': type(error).__name__})
        index['files'].append(file)
    failed = [f['relativePath'] for f in index['files'] if f['status'] in ('parse_error', 'unsupported')]
    if failed:
        parser.error('以下文件未能解析，请检查样表格式：' + '、'.join(failed))
    hashes = collections.defaultdict(list)
    for file in index['files']:
        hashes[file['sha256']].append(file)
    duplicate_groups = []
    for digest, group in hashes.items():
        if len(group) > 1:
            duplicate_groups.append({'sha256': digest, 'fileIds': [f['id'] for f in group]})
            for file in group:
                add_issue(index, file, 'byte_identical_duplicate', '此文件与其他资料逐字节相同；不得重复入账。', 'warning', details={'fileIds': [f['id'] for f in group if f['id'] != file['id']]})
    # Verify content and metadata after the complete scan. Fail before publishing if sources changed.
    if {p.relative_to(source).as_posix() for p in source.rglob('*') if p.is_file()} != set(initial):
        raise RuntimeError('Source file set changed during scan; no new index was published.')
    for path in paths:
        stat = path.stat()
        if (stat.st_size, stat.st_mtime_ns, sha256_file(path)) != initial[path.relative_to(source).as_posix()]:
            raise RuntimeError('A source file changed during scan; no new index was published.')
    sheets = [s for f in index['files'] for s in f['sheets']]
    index['summary'] = {'fileCount': len(paths), 'spreadsheetCount': sum(f['extension'] in ('.xls', '.xlsx') for f in index['files']),
                        'sheetCount': len(sheets), 'nonEmptyRowCount': sum(len(s['rows']) for s in sheets),
                        'spreadsheetSheetCount': sum(len(f['sheets']) for f in index['files'] if f['extension'] in ('.xls', '.xlsx')),
                        'documentSectionCount': sum(len(f['sheets']) for f in index['files'] if f['extension'] in ('.docx', '.pptx')),
                        'nonEmptyCellCount': sum(len(r['cells']) for s in sheets for r in s['rows']),
                        'sourceNoteCount': sum('note' in c for s in sheets for r in s['rows'] for c in r['cells']),
                        'candidateCount': len(index['candidates']), 'issueCount': len(index['issues']),
                        'extensionCounts': dict(collections.Counter(f['extension'] for f in index['files'])),
                        'categoryCounts': dict(collections.Counter(f['category'] for f in index['files'])),
                        'statusCounts': dict(collections.Counter(f['status'] for f in index['files'])),
                        'candidateKindCounts': dict(collections.Counter(c['kind'] for c in index['candidates'])),
                        'issueCodeCounts': dict(collections.Counter(i['code'] for i in index['issues'])),
                        'formulaCount': sum(f.get('formulaCount', 0) for f in index['files']),
                        'missingFormulaCacheCount': sum(f.get('missingFormulaCacheCount', 0) for f in index['files']),
                        'duplicateGroups': duplicate_groups, 'sourceIntegrityVerified': True,
                        'financialPostingCount': 0}
    out_dir.mkdir(parents=True, exist_ok=True)
    archive_previous_index(output, index)
    write_sqlite(index, database)
    atomic_json(output, index)
    print(dumps({'success': True, 'summary': index['summary']}))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
