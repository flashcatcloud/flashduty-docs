import importlib.util
import json
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).parents[1] / "scripts/site_search.py"
SPEC = importlib.util.spec_from_file_location("site_search", SCRIPT)
SITE = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(SITE)


class SlugTest(unittest.TestCase):
    # Heading -> id pairs taken from pages rendered by Mintlify.
    CASES = [
        ("让 AI 帮您配置降噪", "让-ai-帮您配置降噪"),
        ("一句话综述（At a glance）", "一句话综述（at-a-glance）"),
        ("@ 提及召唤", "@-提及召唤"),
        ("经 API / CLI 创建时怎么指定（`run_in`）", "经-api-/-cli-创建时怎么指定（run_in）"),
        ("DUTY.md 结构", "duty-md-结构"),
        ("1. 数据处理的目的和范围", "1-数据处理的目的和范围"),
        ("邮件集成可以上传 .eml 试用", "邮件集成可以上传-eml-试用"),
        ("CLI：全局 --fields 字段投影", "cli：全局-fields-字段投影"),
        ("对比 Prometheus 原生的 absent() 函数", "对比-prometheus-原生的-absent-函数"),
        ("通过 ${var} 引用标签", "通过-$var-引用标签"),
        ("为什么不能用 /(.*)/ 提取 alert key", "为什么不能用-/-/-提取-alert-key"),
        ("关联团队 (Team)", "关联团队-team"),
        ("Inbound: letting external agents call AI SRE", "inbound-letting-external-agents-call-ai-sre"),
        ("What is AI SRE?", "what-is-ai-sre"),
        ("Permissions & scope", "permissions-&-scope"),
        ("Your first investigation (~5 min)", "your-first-investigation-5-min"),
        ("Feishu topic groups include the previous 10 minutes; DingTalk passes quotes",
         "feishu-topic-groups-include-the-previous-10-minutes-dingtalk-passes-quotes"),
        ('New "Continue conversation" entries', "new-“continue-conversation”-entries"),
        ("What's working", "what’s-working"),
        ("`/fd_<suffix>` slash commands", "/fd_<suffix>-slash-commands"),
    ]

    def test_matches_rendered_ids(self):
        for heading, expected in self.CASES:
            with self.subTest(heading=heading):
                self.assertEqual(SITE.slug(SITE.heading_text(heading)), expected)


class PlainTextTest(unittest.TestCase):
    def test_tables_and_markup_are_flattened(self):
        text = SITE.plain("| 项目 | 说明 |\n| :--- | :--- |\n| `run_in` | **值** |")
        self.assertEqual(text, "项目 说明 run_in 值")


class PageRecordsTest(unittest.TestCase):
    def page(self, root, rel, text):
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def test_sections_anchors_and_kinds(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            path = self.page(root, "zh/on-call/demo.mdx", "\n".join([
                "---",
                'title: "演示页"',
                'description: "页面描述"',
                'keywords: ["关键词一", "关键词二"]',
                "---",
                "",
                "开头段落，含 [链接文字](/zh/x) 和 <Tip>**提示**</Tip>。",
                "",
                "{/*",
                "## 被注释的标题",
                "*/}",
                "",
                "## 配置方式",
                "",
                '<Step title="第一步">内容一</Step>',
                "",
                "```bash",
                "## 代码里的注释不是标题",
                "```",
                "",
                "### 配置方式",
                "",
                "第二段",
            ]))
            records = SITE.page_records(root, path, "zh")
        self.assertEqual([(r["heading"], r["anchor"]) for r in records],
                         [("", ""), ("配置方式", "配置方式"), ("配置方式", "配置方式-2")])
        intro, first, _ = records
        self.assertEqual(intro["page"], "/zh/on-call/demo")
        self.assertEqual(intro["page_title"], "演示页")
        self.assertEqual(intro["keywords"], "关键词一 关键词二")
        self.assertIn("页面描述", intro["content"])
        self.assertIn("链接文字", intro["content"])
        self.assertNotIn("/zh/x", intro["content"])
        self.assertIn("第一步", first["content"])
        self.assertIn("代码里的注释不是标题", first["content"])
        self.assertEqual({r["kind"] for r in records}, {"guide"})
        self.assertEqual(len({r["id"] for r in records}), 3)

    def test_link_only_page_is_skipped(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            path = self.page(root, "en/status.mdx", '---\ntitle: "Status"\nurl: "https://example.com"\n---\n')
            self.assertEqual(SITE.page_records(root, path, "en"), [])

    def test_kind_by_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            kinds = {}
            for rel in ["en/changelog/changelog.mdx", "en/developer/cli.mdx", "en/openapi/introduction.mdx",
                        "en/on-call/channel/escalation-rule.mdx"]:
                path = self.page(root, rel, '---\ntitle: "T"\n---\n\nBody\n')
                kinds[rel] = SITE.page_records(root, path, "en")[0]["kind"]
        self.assertEqual(kinds, {
            "en/changelog/changelog.mdx": "changelog",
            "en/developer/cli.mdx": "reference",
            "en/openapi/introduction.mdx": "reference",
            "en/on-call/channel/escalation-rule.mdx": "guide",
        })


class BuildTest(unittest.TestCase):
    def test_refuses_an_empty_locale(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "zh").mkdir()
            (root / "en").mkdir()
            (root / "en/a.mdx").write_text('---\ntitle: "A"\n---\n\nBody\n', encoding="utf-8")
            (root / "docs.json").write_text("{}", encoding="utf-8")
            with self.assertRaises(SystemExit):
                SITE.build(root)


class ApiRecordsTest(unittest.TestCase):
    def test_operations_from_referenced_specs(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "api-reference").mkdir()
            spec = {"paths": {"/channel/list": {"post": {
                "summary": "查询协作空间列表",
                "tags": ["协作空间"],
                "description": "按条件查询",
                "x-mint": {"href": "/zh/api-reference/on-call/channel-list", "content": "## 限制说明\n\n每分钟 300 次"},
            }}}}
            (root / "api-reference/on-call.openapi.zh.json").write_text(json.dumps(spec), encoding="utf-8")
            (root / "docs.json").write_text(json.dumps({"navigation": {"languages": [
                {"language": "zh", "tabs": [{"tab": "API", "groups": [{"group": "On-call", "openapi": "api-reference/on-call.openapi.zh.json"}]}]},
            ]}}), encoding="utf-8")
            records = SITE.api_records(root, SITE.nav_trails(root)[1])
        self.assertEqual(len(records), 1)
        r = records[0]
        self.assertEqual((r["page"], r["page_title"], r["kind"], r["locale"]),
                         ("/zh/api-reference/on-call/channel-list", "查询协作空间列表", "reference", "zh"))
        self.assertIn("POST /channel/list", r["content"])
        self.assertIn("每分钟 300 次", r["content"])
        self.assertEqual(r["section"], "On-call › 协作空间")


class NavTrailsTest(unittest.TestCase):
    def test_group_trail_without_tab(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "docs.json").write_text(json.dumps({"navigation": {"languages": [
                {"language": "zh", "tabs": [{"tab": "On-call", "groups": [
                    {"group": "集成中心", "pages": ["zh/a", {"group": "告警集成", "pages": ["zh/b"]}]},
                ]}]},
            ]}}), encoding="utf-8")
            pages, _ = SITE.nav_trails(root)
        self.assertEqual(pages, {"/zh/a": "集成中心", "/zh/b": "集成中心 › 告警集成"})


class SettingsTest(unittest.TestCase):
    def test_ranking_uses_record_fields(self):
        settings = json.loads(SITE.SETTINGS.read_text(encoding="utf-8"))
        record = SITE.record("zh", "/zh/x", "T", "", "", "c", "guide")
        for field in settings["searchableAttributes"] + settings["filterableAttributes"] + [settings["distinctAttribute"]]:
            self.assertIn(field, record)
        self.assertIn("rank:asc", settings["rankingRules"])


if __name__ == "__main__":
    unittest.main()
