"""Render the maintained technical Markdown into the existing offline HTML shell."""
from pathlib import Path
from html import unescape
import re
import zipfile
from markdown_it import MarkdownIt

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "一期技术方案"
target = DOCS / "一期技术方案.html"
shell = target.read_text().split("<main>", 1)[0]
markdown = MarkdownIt("commonmark", {"html": True}).enable("table")
def section(name, file):
    text = markdown.render((DOCS / file).read_text())
    def inline(match):
        source, alt = unescape(match[1]), unescape(match[2])
        asset = DOCS / source
        if asset.suffix != ".svg" or not asset.is_file():
            return match[0]
        return "<figure>" + asset.read_text() + "</figure>"
    text = re.sub(r'<img src="([^"]+)" alt="([^"]*)"[^>]*>', inline, text)
    text = text.replace("<table>", '<div class="table"><table>').replace("</table>", "</table></div>")
    return f'<section id="{name}">{text}</section>'
target.write_text(shell + "<main>" + "".join(section(*item) for item in [
    ("design","技术方案.md"),("model","数据模型.md"),("api","接口索引.md"),("metric-series","指标模块设计.md")
]) + "</main></html>")
(ROOT / "指标口径与填报记录.html").write_text(
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>指标模块设计</title><style>body{max-width:960px;margin:32px auto;padding:0 16px;font:16px/1.7 system-ui}figure{margin:20px 0}svg{width:100%}.table{overflow:auto}td,th{padding:6px;text-align:left;border-bottom:1px solid #ddd}code{overflow-wrap:anywhere}</style><main>'
    + section("metric-series","指标模块设计.md") + "</main></html>")
with zipfile.ZipFile(ROOT / "衡策一期技术方案.zip", "w", zipfile.ZIP_DEFLATED) as package:
    for source in sorted(DOCS.rglob("*")):
        if source.is_file() and not source.name.startswith("."):
            package.write(source, str(source.relative_to(ROOT)))
    for file in ["002_sop_seal.sql","003_metric_series.sql","004_plan_lifecycle.sql","005_calculated_metrics.sql","006_shared_series.sql","migrate-metrics.ts","metric-period.ts"]:
        source = ROOT / "hengce/api" / file
        package.write(source, str(source.relative_to(ROOT)))
print("Generated", target, "and 衡策一期技术方案.zip")
