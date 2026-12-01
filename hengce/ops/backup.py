"""将工作库在线备份至指定的新文件，验证后供恢复使用。"""
import argparse,os,sqlite3
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('destination',type=Path);p.add_argument('--source',type=Path,default=Path(__file__).resolve().parents[1]/'data/hengce.sqlite');args=p.parse_args()
if not args.source.is_file():p.error('源库不存在')
fd=os.open(args.destination,os.O_EXCL|os.O_CREAT|os.O_WRONLY,0o600);os.close(fd)
with sqlite3.connect(args.source.resolve().as_uri()+'?mode=ro',uri=True) as src,sqlite3.connect(args.destination) as dest:
    src.backup(dest)
    if dest.execute('pragma integrity_check').fetchone()!=('ok',) or dest.execute('pragma foreign_key_check').fetchone():raise RuntimeError('备份校验失败')
    print('备份通过完整性与外键校验：',args.destination)
