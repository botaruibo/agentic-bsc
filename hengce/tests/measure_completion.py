"""Verify current completion in a real browser with server progress omitted."""
import json
import tempfile
from datetime import timedelta
from pathlib import Path

from playwright.sync_api import sync_playwright, expect
from acceptance import service
from metric_series import client, port, NOW, YEAR


def verify(folder, url):
    accounts = {r[1].split("@")[0]: r[1:] for r in
                (line.split("\t") for line in (Path(folder) / "测试账号.txt").read_text().splitlines())}
    admin = client(url, *accounts["admin"])
    area = admin("/strategyMaps/company/areas", "POST", {"name": "完成率界面验收"})
    cases = [
        ("上升非零基准", "up", "60", {"baseline": "20", "target": "100"}, "完成 50%", 50),
        ("下降非零基准", "down", "60", {"baseline": "100", "target": "20"}, "完成 50%", 50),
        ("超额完成", "up", "120", {"baseline": "20", "target": "100"}, "完成 125%", 100),
        ("负完成率", "up", "0", {"baseline": "20", "target": "100"}, "完成 -25%", 0),
        ("小数精度", "up", "0.2", {"baseline": "0.1", "target": "0.3"}, "完成 50%", 50),
        ("区间下界", "range", "20", {"baseline": "0", "lower": "20", "upper": "80"}, "完成 100%", 100),
        ("区间上界", "range", "80", {"baseline": "0", "lower": "20", "upper": "80"}, "完成 100%", 100),
        ("区间外", "range", "90", {"baseline": "0", "lower": "20", "upper": "80"}, "完成 0%", 0),
        ("里程碑完成", "milestone", "1", {"baseline": "0", "target": "1"}, "完成 100%", 100),
        ("里程碑未完成", "milestone", "0", {"baseline": "0", "target": "1"}, "完成 0%", 0),
        ("数据缺失", "up", None, {"baseline": "0", "target": "100"}, "暂无有效观测", 0),
        ("过期观测", "up", "60", {"baseline": "20", "target": "100"}, "完成 50%（观测已过期）", 50),
    ]
    goals = {}
    for i, (name, direction, value, target, label, width) in enumerate(cases):
        metric = admin("/metrics", "POST", {"code": f"COMPLETION-{i}", "definition": {
            "name": name, "definition": "完成率验收台账", "unit": "元",
            "direction": direction, "cadence": "年度", "freshnessHours": 1 if name == "过期观测" else 100000,
        }})
        goal = admin(f"/areas/{area['id']}/goals", "POST", {
            "name": name, "description": "", "orgId": "sales", "ownerUserId": "admin",
            "responsibleRole": "admin", "periodStart": f"{YEAR}-01-01", "periodEnd": f"{YEAR}-12-31",
            "targets": [{"metricVersionId": metric["versionId"], "mandatory": True, **target}],
        })
        goals[name] = goal
        if value is not None:
            at = NOW - timedelta(hours=2) if name == "过期观测" else NOW
            admin("/observations", "POST", {
                "metricVersionId": metric["versionId"], "period": str(YEAR),
                "value": value, "observedAt": at.isoformat(), "evidenceRef": "浏览器验收",
            })

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.set_default_timeout(8000)
        errors, requests = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda request: requests.append(request.url))

        def omit_progress(route):
            response = route.fetch()
            body = response.json()
            for item in body["data"]["items"]:
                for measure in (item.get("snapshot") or {}).get("measures", []):
                    measure.pop("progress", None)
            route.fulfill(response=response, json=body)

        page.route("**/goalProgress?*", omit_progress)
        page.goto(url)
        page.get_by_label("登录账号").fill(accounts["admin"][0])
        page.get_by_label("密码", exact=True).fill(accounts["admin"][1])
        page.get_by_role("button", name="登录", exact=True).click()
        page.get_by_role("button", name="目标清单", exact=True).click()
        for name, direction, value, target, label, width in cases:
            row = page.locator(".goal-entry").filter(has=page.get_by_role("heading", name=name, exact=True))
            expect(row.locator(".goal-track")).to_contain_text(label)
            assert row.locator(".track i").evaluate("(el)=>el.style.width") == f"{width}%"

        row = page.locator(".goal-entry").filter(has=page.get_by_role("heading", name="上升非零基准", exact=True))
        row.get_by_role("button", name="关联指标", exact=True).click()
        dialog = page.get_by_role("dialog")
        preview = dialog.locator(".completion-preview")
        expect(preview).to_contain_text("完成 50%")
        before = len(requests)
        dialog.get_by_label("目标值", exact=True).fill("180")
        expect(preview).to_contain_text("完成 25%")
        dialog.get_by_label("目标值", exact=True).fill("20")
        expect(preview).to_contain_text("目标值不能等于基准值")
        dialog.get_by_label("目标值", exact=True).fill("10")
        expect(preview).to_contain_text("目标值须高于基准值")
        dialog.get_by_label("目标值", exact=True).fill("")
        expect(preview).to_contain_text("请填写有效的基准值和目标值")
        dialog.get_by_label("目标值", exact=True).fill("180")
        assert len(requests) == before, "Editing thresholds must not request a calculation"
        for width in [1440, 390, 320]:
            page.set_viewport_size({"width": width, "height": 1000})
            assert page.evaluate("document.documentElement.scrollWidth===innerWidth")
            assert dialog.evaluate("(el)=>el.scrollWidth<=el.clientWidth+1")
        dialog.get_by_role("button", name="取消", exact=True).click()
        expect(row.locator(".goal-track")).to_contain_text("完成 50%")
        goal_id = goals["上升非零基准"]["id"]
        assert admin(f"/goals/{goal_id}")["revision"] == goals["上升非零基准"]["revision"]

        # Saving refreshes the official data, while an omitted server progress remains harmless.
        row.get_by_role("button", name="关联指标", exact=True).click()
        dialog.get_by_label("目标值", exact=True).fill("180")
        dialog.get_by_role("button", name="保存", exact=True).click()
        expect(page.get_by_role("status")).to_have_text("已保存")
        expect(row.locator(".goal-track")).to_contain_text("完成 25%")
        row.get_by_role("button", name="查看详情", exact=True).click()
        expect(dialog).to_contain_text("完成 25%")
        dialog.get_by_role("button", name="关闭", exact=True).click()
        page.set_viewport_size({"width": 1440, "height": 1000})
        page.locator("nav").get_by_role("link", name="目标与计划", exact=True).click()
        page.get_by_role("button", name="树形画板", exact=True).click()
        page.locator(".tree-goal").filter(has_text="上升非零基准").click()
        expect(dialog).to_contain_text("完成 25%")
        expect(dialog.locator("progress")).to_have_attribute("value", "25")
        assert not errors, errors
        browser.close()
    print("PASS 12种完成率情形、服务端progress缺省、实时预览无请求、取消不写入、保存刷新、两种详情及窄屏")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="hengce-completion-") as folder:
        with service(folder, port()) as url:
            verify(folder, url)
