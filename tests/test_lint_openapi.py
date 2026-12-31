"""Unit tests for the secret and webhook guard in scripts/lint_openapi.py."""
import importlib.util
import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("lint_openapi", ROOT / "scripts/lint_openapi.py")
LINT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(LINT)


def _run_secret_lint(payload):
    rep = LINT.Reporter()
    LINT.lint_secrets(payload, "test.openapi.json", rep)
    return rep.violations


class SecretGuardTest(unittest.TestCase):
    def test_rejects_live_looking_im_webhooks(self):
        # Fabricated, non-real tokens shaped like live IM webhook credentials.
        samples = [
            ("feishu v2", "https://open.feishu.cn/open-apis/bot/v2/hook/9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d"),
            ("feishu v1", "https://open.feishu.cn/open-apis/bot/hook/9a8b7c6d5e4f4a3b9c2d1e0f9a8b7c6d"),
            ("lark v2", "https://open.larksuite.com/open-apis/bot/v2/hook/1f2e3d4c-5b6a-4789-8abc-def012345678"),
            ("dingtalk", "https://oapi.dingtalk.com/robot/send?access_token=9f8e7d6c5b4a392817263544536271809f8e7d6c5b4a39281726354453627180"),
            ("wecom", "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=7c6d5e4f-3a2b-4c1d-8e9f-0a1b2c3d4e5f"),
            ("zoom", "https://integrations.zoom.us/chat/webhooks/incomingwebhook/AbCdEfGhIjKlMnOpQrStUv"),
            ("slack", "https://hooks.slack.com" + "/services/" + "/".join(["T1234ABCD", "B5678EFGH", "aBcDeFgHiJkLmNoPqRsTuVwX"])),
        ]
        for name, url in samples:
            with self.subTest(name=name):
                violations = _run_secret_lint({"example": {"token": url}})
                self.assertEqual(len(violations), 1, f"expected 1 violation for {name}, got {violations}")
                self.assertEqual(violations[0][1], "live-secret-or-webhook")
                # Violation messages must not echo the raw token back.
                self.assertNotIn(url, violations[0][3])

    def test_rejects_zoom_verify_token_and_bare_im_bot_tokens(self):
        payload = {
            "items": [
                {
                    "type": "zoom",
                    "settings": {
                        "token": "https://integrations.zoom.us/chat/webhooks/incomingwebhook/example-webhook",
                        "verify_token": "Ab9Cd8Ef7Gh6Ij5Kl4Mn3O",
                    },
                },
                {
                    "type": "feishu",
                    "settings": {
                        "token": "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d",
                    },
                },
            ]
        }
        violations = _run_secret_lint(payload)
        self.assertEqual(len(violations), 2, f"got {violations}")

    def test_rejects_flashduty_32_to_35_char_real_keys(self):
        payload = {
            "query_url": "https://api.flashcat.cloud/event/push/alert/prometheus?integration_key=9f8e7d6c5b4a39281726354453627180131",
            "app_key": "9f8e7d6c5b4a39281726354453627180",
            "client_token": "8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d131",
        }
        violations = _run_secret_lint(payload)
        self.assertEqual(len(violations), 3, f"got {violations}")

    def test_allows_synthetic_placeholders_and_non_credential_hex_ids(self):
        payload = {
            "feishu_zero": "https://open.feishu.cn/open-apis/bot/v2/hook/00000000-0000-0000-0000-000000000000",
            "lark_example": "https://open.larksuite.com/open-apis/bot/v2/hook/example-hook-token",
            "dingtalk_example": "https://oapi.dingtalk.com/robot/send?access_token=example-access-token",
            "wecom_example": "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=00000000-0000-0000-0000-000000000000",
            "zoom_example": {
                "token": "https://integrations.zoom.us/chat/webhooks/incomingwebhook/example-webhook-id",
                "verify_token": "example-verify-token",
            },
            "zoom_empty": {"verify_token": ""},
            "slack_example": "https://hooks.slack.com" + "/services/" + "/".join(["T00000000", "B00000000", "X" * 24]),
            "integration_key": "0123456789abcdef0123456789abcdef100",
            "client_token": "0123456789abcdef0123456789abcdef101",
            "push_url": "https://api.flashcat.cloud/event/push/alert/prometheus?integration_key=0123456789abcdef0123456789abcdef100",
            "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736",
            "post_mortem_id": "8104935102bf89dc01ac638a5261fe7e",
        }
        violations = _run_secret_lint(payload)
        self.assertEqual(violations, [])

    def test_rejects_non_synthetic_rum_metadata_and_entity_ids(self):
        payload = {
            "application_id": "AbCdEf123456GhIjKl7890",
            "application_ids": ["MnOpQr987654StUvWx3210"],
            "application": {"id": "YzAbCd567890EfGhIj1234"},
            "application_name": "flashcat-demo",
            "created_by": 9876543210987,
            "updated_by": 8765432109876,
            "person_id": "7654321098765",
            "person_ids": [6543210987654],
        }
        violations = _run_secret_lint(payload)
        self.assertEqual(len(violations), 8, f"got {violations}")
        self.assertTrue(all(v[1] == "non-synthetic-example" for v in violations))

    def test_allows_synthetic_rum_metadata_and_entity_ids(self):
        payload = {
            "application_id": "example-app-id-001",
            "application_ids": ["example-app-id-001", "example-app-id-002"],
            "application": {"id": "example-app-id-001"},
            "application_name": "my-web-app",
            "account_id": 1000000000100,
            "created_by": 1000000000001,
            "updated_by": 1000000000002,
            "person_id": "1000000000003",
            "person_ids": [1000000000001, 80011, 42, 0],
            "team_id": 2000000000001,
        }
        violations = _run_secret_lint(payload)
        self.assertEqual(violations, [])

    def test_repo_specs_have_no_live_secrets(self):
        spec_files = sorted(ROOT.glob("api-reference/*.json"))
        self.assertGreater(len(spec_files), 0)
        rep = LINT.Reporter()
        for path in spec_files:
            spec = json.loads(path.read_text(encoding="utf-8"))
            LINT.lint_secrets(spec, path.name, rep)
        self.assertEqual(rep.violations, [])


if __name__ == "__main__":
    unittest.main()
