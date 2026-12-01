"""HTTP and browser regression for display-only historical values; uses an isolated database."""
import calendar
import json
import os
import sqlite3
import tempfile
from datetime import datetime, timezone, timedelta
from pathlib import Path

from jsonschema import Draft7Validator, RefResolver
from playwright.sync_api import sync_playwright, expect
from acceptance import ROOT, service
from metric_series import client, port


def run(folder, url):
    accounts = {email.split("@")[0]: (email, password) for _, email, password in
                [line.split("\t") for line in (Path(folder) / "测试账号.txt").read_text().splitlines()]}
    admin = client(url, *accounts["admin"])
    member = client(url, *accounts["member"])
    manager = client(url, *accounts["manager"])
    now = datetime.now(timezone.utc) - timedelta(seconds=3)
    old = now.replace(day=15, hour=3) - timedelta(days=250)
    period = old.strftime("%Y-%m")
    current = now.strftime("%Y-%m")
    spec = json.loads((ROOT.parent / "一期技术方案/openapi.json").read_text())
    def valid(name, data):
        Draft7Validator(spec["components"]["schemas"][name],
                        resolver=RefResolver.from_schema(spec)).validate(data)
    def metric(name, aggregation="latest", cadence="月度", calculation=None):
        return admin("/metrics", "POST", {"code": name, "definition": {
            "name": name, "definition": "周期展示验收", "unit": "元", "direction": "up",
            "cadence": cadence, "freshnessHours": 100000, "ownerUserId": "member",
            "aggregation": aggregation, "type": "calculated" if calculation else "manual",
            "sourceType": "calculated" if calculation else "manual", "sourceName": "验收台账",
            **({"calculation": calculation} if calculation else {})}})
    def observe(m, value, at=old, supersedes=None):
        return member("/observations", "POST", {
            "metricVersionId": m["versionId"], "period": at.strftime("%Y-%m-%d" if m["definition"]["cadence"] == "日度" else "%Y-%m"),
            "value": value, "observedAt": at.isoformat(), "evidenceRef": "展示验收证据",
            **({"supersedesId": supersedes} if supersedes else {})})
    def detail(m):
        data = member(f"/metrics/{m['id']}?versionId={m['versionId']}")
        valid("MetricDetail", data)
        return data
    main = metric("PROGRESS_SUM", "sum")
    first = observe(main, "10")
    observe(main, "20", old + timedelta(minutes=1))
    observe(main, "30", old + timedelta(minutes=2), first["id"])
    data = detail(main)
    assert len(data["series"]) == 4 and all(p["value"] is None for p in data["series"])
    assert data["displayValue"]["value"] == "50" and data["displayValue"]["period"] == period
    assert data["displayValue"]["isFallback"] and data["displayValue"]["requestedPeriod"] == current
    manager(f"/metrics/{main['id']}", status=404)
    zero = metric("LATEST_ZERO")
    observe(zero, "100", old - timedelta(days=32))
    observe(zero, "0")
    assert detail(zero)["displayValue"]["value"] == "0"
    average = metric("HISTORY_AVERAGE", "avg")
    observe(average, "10")
    observe(average, "20")
    assert detail(average)["displayValue"]["value"] == "15"
    empty = metric("EMPTY")
    assert detail(empty)["displayValue"]["value"] is None and not detail(empty)["displayValue"]["isFallback"]
    daily = metric("OLD_DAILY", cadence="日度")
    ancient = now.replace(hour=3) - timedelta(days=1500)
    observe(daily, "7", ancient)
    assert detail(daily)["displayValue"]["period"] == ancient.strftime("%Y-%m-%d")
    revised = admin(f"/metrics/{zero['id']}", "PUT", {**zero["definition"], "name": "LATEST_ZERO_V2","seriesPolicy":"new"}, rev=1)
    assert detail(revised)["displayValue"]["value"] is None and detail(zero)["displayValue"]["value"] == "0"
    calc = metric("NO_CALC_FALLBACK", calculation={
        "fn": "sum", "sourceVersionIds": [main["versionId"]], "window": "periods", "periodCount": 3})
    assert detail(calc)["displayValue"]["value"] == "0" and not detail(calc)["displayValue"]["isFallback"]
    area = admin("/strategyMaps/company/areas", "POST", {"name": "展示验收领域"})
    def goal(name, start=None, end=None, m=main):
        return admin(f"/areas/{area['id']}/goals", "POST", {
            "name": name, "description": "", "orgId": "group", "ownerUserId": "member",
            "responsibleRole": "member", "periodStart": start or f"{old.year}-01-01",
            "periodEnd": end or f"{now.year}-12-31",
            "targets": [{"metricVersionId": m["versionId"], "baseline": "0", "target": "100", "mandatory": True}]})
    g = goal("展示验收目标")
    admin(f"/goals/{g['id']}/tacticalPlans", "POST",
          {"name": "展示验收计划", "orgId": "group", "ownerUserId": "member", "restricted": False, "executionPercent": 35})
    future = goal("未开始目标", start=f"{now.year+1}-01-01", end=f"{now.year+1}-12-31")
    ended = goal("已结束目标", end=f"{old.year}-{old.month:02d}-{calendar.monthrange(old.year,old.month)[1]}")
    def progresses():
        points = member("/goalProgress")["items"]
        for p in points:
            valid("GoalProgress", p)
        return {p["goalId"]: p for p in points}
    points = progresses()
    p = points[g["id"]]
    assert p["snapshot"]["status"] == "unknown" and "value" not in p["snapshot"]["measures"][0]
    assert p["displayMeasures"][0]["value"] == "50" and p["displayMeasures"][0]["isFallback"]
    assert "value" not in points[future["id"]]["displayMeasures"][0]
    assert points[ended["id"]]["displayMeasures"][0]["value"] == "50"
    assert not points[ended["id"]]["displayMeasures"][0].get("isFallback")
    frozen = p["snapshot"]
    historical = member("/goalProgress?asOf=" + datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"))["items"]
    assert all("displayMeasures" not in p for p in historical)
    assert next(p["snapshot"] for p in historical if p["goalId"] == g["id"]) == frozen
    # Current conflicts must remain visible. Historical conflicts can be skipped.
    db = sqlite3.connect(Path(folder) / "acceptance.sqlite")
    tenant = db.execute("SELECT tenant_id FROM metric_version WHERE id=?", (main["versionId"],)).fetchone()[0]
    conflict = metric("CONFLICT")
    observe(conflict, "8", old - timedelta(days=32))
    observe(conflict, "9", old)
    db.execute("INSERT INTO metric_migration_conflict VALUES(?,?,?,?,?,NULL)",
               (tenant, "historical-conflict", conflict["versionId"], period, '["legacy-history"]'))
    db.commit()
    assert detail(conflict)["displayValue"]["value"] == "8"
    db.execute("INSERT INTO metric_migration_conflict VALUES(?,?,?,?,?,NULL)",
               (tenant, "current-conflict", conflict["versionId"], current, '["legacy-current"]'))
    db.commit()
    result = detail(conflict)["displayValue"]
    assert result["value"] is None and result["pendingConfirmation"] and not result["isFallback"]
    print("PASS HTTP: historical gaps, zero, aggregate/correction, >1200 periods, versions, access, conflicts, frozen snapshots, calculated zero")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=os.environ.get("HC_BROWSER_CHANNEL", "chrome"))
        page = browser.new_page(viewport={"width": 1440, "height": 1000}, reduced_motion="reduce")
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url)
        page.get_by_label("登录账号").fill(accounts["admin"][0])
        page.get_by_label("密码", exact=True).fill(accounts["admin"][1])
        page.get_by_role("button", name="登录", exact=True).click()
        health = page.locator(".home-health").filter(has_text="展示验收领域")
        expect(health).to_contain_text("必达指标")
        alert = page.locator(".home-alert").filter(has_text="展示验收目标")
        expect(alert).to_contain_text("50元")
        expect(alert).to_contain_text(period)
        expect(alert).to_contain_text("待填报")
        page.get_by_role("button", name="目标清单", exact=True).click()
        entry = page.locator(".goal-entry").filter(has=page.get_by_role("heading", name="展示验收目标", exact=True))
        expect(entry).to_contain_text("历史参考完成 50%")
        expect(entry).to_contain_text(period)
        page.locator("nav").get_by_role("link", name="目标与计划", exact=True).click()
        row = page.locator(".goal-row").filter(has=page.get_by_role("button", name="展示验收目标", exact=True))
        expect(row).to_contain_text("实际 50元")
        expect(row).to_contain_text("目标 ≥ 100元")
        expect(row.locator(".tactic .tactic-progress")).to_contain_text("35%")
        expect(row.locator(".tactic .goal-measures")).to_have_count(0)
        row.get_by_role("button", name="查看目标", exact=True).click()
        expect(page.get_by_role("dialog")).to_contain_text("历史参考完成 50%")
        page.get_by_role("button", name="关闭", exact=True).click()
        row.get_by_role("button", name="查看计划：展示验收计划", exact=True).click()
        expect(page.get_by_role("dialog")).to_contain_text("35%")
        expect(page.get_by_role("dialog").locator(".goal-measures")).to_have_count(0)
        page.keyboard.press("Escape")
        page.get_by_role("button", name="树形画板", exact=True).click()
        expect(page.locator(".tree-root")).to_contain_text("必达指标")
        tree = page.locator(".tree-column").filter(has_text="展示验收领域")
        expect(tree.locator(".tree-goal").filter(has_text="展示验收目标")).to_contain_text("历史参考完成 50%")
        expect(tree.locator(".tree-tactic .tactic-progress")).to_contain_text("35%")
        page.get_by_role("button", name="层级列表", exact=True).click()
        row.scroll_into_view_if_needed()
        artifacts = Path(os.environ.get("HC_DISPLAY_ARTIFACTS", folder))
        artifacts.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(artifacts / "plans.png"))
        page.set_viewport_size({"width": 390, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "plan mobile overflow"
        page.locator("nav").get_by_role("link", name="指标", exact=True).click()
        tile = page.locator(".lib-tile").filter(has=page.get_by_role("heading", name="PROGRESS_SUM", exact=True))
        tile.scroll_into_view_if_needed()
        expect(tile).to_contain_text("50元")
        expect(tile).to_contain_text(period)
        expect(tile).to_contain_text("最近有数据")
        assert "较上月" not in tile.inner_text()
        tile.get_by_role("button", name="查看指标", exact=True).click()
        expect(page.locator(".metric-latest")).to_contain_text("50元")
        expect(page.locator(".metric-latest")).to_contain_text(period)
        assert page.locator(".metric-series tbody tr").first.locator("td").first.inner_text() == "—"
        page.get_by_role("button", name="关闭", exact=True).click()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "metric mobile overflow"
        page.locator("nav").get_by_role("link", name="首页", exact=True).click()
        expect(page.locator(".home-health").filter(has_text="展示验收领域")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "home mobile overflow"
        page.screenshot(path=str(artifacts / "home-mobile.png"))
        assert not errors, errors
        browser.close()
    # New current-period input replaces the projection and updates official state.
    observe(main, "120", now)
    p = progresses()[g["id"]]
    assert p["snapshot"]["status"] == "met" and not p["displayMeasures"][0].get("isFallback")
    assert detail(main)["displayValue"]["value"] == "120" and not detail(main)["displayValue"]["isFallback"]
    assert db.execute("SELECT result_json FROM progress_snapshot WHERE id=?", (frozen["id"],)).fetchone()[0] == json.dumps(
        {k: frozen[k] for k in ["status", "measures"]}, separators=(",", ":"), ensure_ascii=False)
    db.close()
    print("PASS UI: home, plan list/tree, goal/plan details, metric card/detail, desktop/mobile; current input restores official progress")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="hengce-progress-") as folder:
        with service(folder, port()) as url:
            run(folder, url)
