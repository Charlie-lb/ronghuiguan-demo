"""生成一份完全虚构的 Excel 样表，供历史资料导入练习使用。"""
import argparse
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir', type=Path, required=True, help='专门存放虚构样表的目录')
    args = parser.parse_args()
    target = args.output_dir / '每日登记表' / '教学用2025年1月登记表.xlsx'
    target.parent.mkdir(parents=True, exist_ok=True)
    book = Workbook()
    book.properties.creator = 'Ronghui Demo'
    sheet = book.active
    sheet.title = '15日'
    sheet.append(['姓名', '项目', '服务员工', '服务消耗（元）', '当日收款（元）', '备注'])
    sheet.append(['教学顾客甲', '虚构护理 A', '教学员工乙', 90, 60, '虚构示例，仅供历史核对'])
    sheet.freeze_panes = 'B2'
    for cell in sheet[1]:
        cell.fill = PatternFill('solid', fgColor='20493E')
        cell.font = Font(color='FFFFFF', bold=True)
    for column, width in zip('ABCDEF', (18, 18, 18, 19, 19, 32)):
        sheet.column_dimensions[column].width = width
    for cell in ('D2', 'E2'):
        sheet[cell].number_format = '#,##0.00'
    try:
        with target.open('xb') as stream:
            book.save(stream)
    except FileExistsError:
        parser.exit(0, '样表文件已经存在。如需重新生成，请另选空目录。\n')
    finally:
        book.close()
    print(target)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
