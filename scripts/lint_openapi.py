#!/usr/bin/env python3
"""Lint Flashduty public OpenAPI specs for documentation quality.

Stdlib-only. Lints every api-reference/*.openapi.*.json file (per-module and
consolidated) and fails on:

  missing-description  every schema property must carry a non-empty description
                       (recursively, including array item objects and inline
                       allOf members; pure $ref nodes are exempt)
  epoch-wording        integer fields named ts / timestamp / *_at / *_time must
                       mention Unix/epoch/timestamp/时间戳 in the description —
                       the go-flashduty SDK maps these fields by description text
  enum-undocumented    every value of a string enum must be mentioned in the
                       property description (backticked or bare), so readers
                       learn what each value means
  missing-example      every operation needs a request example (when it has a
                       request body) and a 200 response example
  int-enum-undocumented  every value of an integer enum must be mentioned in the
                       property description
  required-undeclared  a schema's `required` may only name its own properties
                       (schemas composed with allOf are exempt)
  missing-403          every operation documents the 403 response (APP Key
                       scopes can deny any operation)
  example-mismatch     request and 200 response examples must match their schema:
                       types, enum members, no undeclared keys, and required keys
                       present in responses
  description-too-long the operation description is the one-line subtitle;
                       longer prose belongs in x-mint.content
  bad-ref              every $ref must point inside the same file
                       (`#/components/...`) at an entry that exists; Mintlify
                       rejects the whole spec on one bare or dangling $ref
  undeclared-tag       operation tags must be declared in the spec's tags list;
                       a typo creates an unexpected automatic navigation group
  missing-access       every operation carries `x-flashduty-access: read|write`,
                       taken from the read/write segment of the API's registry
                       name; the SDK, CLI and MCP server gate write calls on it
  access-mismatch      one method + path must carry the same access value in
                       every spec file (en/zh, per-module and consolidated)
  live-secret-or-webhook  spec files must not contain real IM bot webhook URLs,
                       verify tokens, Flashduty 32-35 char keys, or cloud/VCS
                       credentials; use clearly synthetic placeholders instead
  non-synthetic-example  example RUM application IDs/names and entity IDs must
                       use clearly synthetic placeholders rather than real
                       generated identifiers or internal product names

Usage:
  python3 scripts/lint_openapi.py            # lint all spec files, exit 1 on violations
  python3 scripts/lint_openapi.py --warn-only
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC_GLOB = "api-reference/*.json"

EPOCH_RE = re.compile(r"\b(unix|epoch|timestamp)\b|时间戳", re.I)
EPOCH_NAME_RE = re.compile(r"^(ts|timestamp)$|_at$|_time$")
# duration-ish names that only look like timestamps
DURATION_HINT_RE = re.compile(r"timeout|interval|duration|delay|elapsed")

# enum value sets whose meaning is self-evident everywhere they appear;
# anything else must explain each value in the property description
WELL_KNOWN_ENUMS = [
    {"Critical", "Warning", "Info"},
    {"Critical", "Warning", "Info", "Ok"},
    {"enabled", "disabled"},
    {"success", "failed"},
]

# the operation `description` renders as the page subtitle
MAX_OP_DESCRIPTION = 220

# field-name exemptions: order-by enums list sortable field names, whose
# meaning lives on the referenced fields themselves
ENUM_EXEMPT_NAMES = re.compile(r"^(orderby|order_by)$")

PLACEHOLDER_WORD_RE = re.compile(
    r"(example|placeholder|your[_-]|<your|dummy|fake|sample|test[_-]?token|"
    r"changeme|replace[_-]?me|redacted|xxx+|\*{3,})",
    re.I,
)
SEQUENTIAL_HEX_RE = re.compile(r"^(?:0123456789abcdef){2,}(?:\d{0,4})?$", re.I)
ALL_ZERO_OR_REPEAT_UUID_RE = re.compile(
    r"^(?:0{8}-0{4}-0{4}-0{4}-0{12}|"
    r"([0-9a-f])\1{7}-\1{4}-\1{4}-\1{4}-\1{12}|"
    r"11111111-2222-3333-4444-555555555555|"
    r"12345678-1234-1234-1234-1234567890ab)$",
    re.I,
)

# IM bot webhook URLs where the captured group is the secret token segment.
WEBHOOK_URL_CHECKS = [
    (
        "Feishu/Lark bot webhook",
        re.compile(
            r"https?://open\.(?:feishu\.cn|larksuite\.com)/open-apis/bot/(?:v2/)?hook/([^\s\"'<>/?#]+)",
            re.I,
        ),
    ),
    (
        "DingTalk bot webhook",
        re.compile(
            r"https?://oapi\.dingtalk\.com/robot/send\?[^\s\"'<>]*\baccess_token=([^\s\"'<>&#]+)",
            re.I,
        ),
    ),
    (
        "WeCom bot webhook",
        re.compile(
            r"https?://qyapi\.weixin\.qq\.com/cgi-bin/webhook/send\?[^\s\"'<>]*\bkey=([^\s\"'<>&#]+)",
            re.I,
        ),
    ),
    (
        "Zoom incoming webhook",
        re.compile(
            r"https?://integrations\.zoom\.us/chat/webhooks/incomingwebhook/([^\s\"'<>/?#]+)",
            re.I,
        ),
    ),
    (
        "Teams incoming webhook",
        re.compile(
            r"https?://[^\s\"'<>]*webhook\.office\.com/webhookb2/([^\s\"'<>]+)",
            re.I,
        ),
    ),
    (
        "Discord webhook",
        re.compile(
            r"https?://(?:discord\.com|discordapp\.com)/api/webhooks/\d+/([^\s\"'<>/?#]+)",
            re.I,
        ),
    ),
    (
        "Telegram bot token",
        re.compile(
            r"https?://api\.telegram\.org/bot(\d+:[A-Za-z0-9_-]{20,})",
            re.I,
        ),
    ),
]
SLACK_WEBHOOK_RE = re.compile(
    r"https?://hooks\.slack\.com/services/([A-Z0-9]+)/([A-Z0-9]+)/([A-Za-z0-9]+)"
)
FLASHDUTY_KEY_QUERY_RE = re.compile(
    r"\b(?:app_key|integration_key|client_token)=([0-9a-f]{32,35})\b",
    re.I,
)
FLASHDUTY_HEX_KEY_RE = re.compile(r"^[0-9a-f]{32,35}$", re.I)
CREDENTIAL_FIELD_NAMES = {
    "app_key",
    "integration_key",
    "client_token",
    "api_key",
    "access_token",
    "webhook_secret",
    "sign_secret",
}
CREDENTIAL_FIELD_SUFFIXES = ("_app_key", "_integration_key", "_client_token")
IM_BOT_TYPES = {"feishu", "lark", "wecom", "dingtalk", "zoom", "slack"}
CLOUD_OR_VCS_SECRET_CHECKS = [
    ("AWS access key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("Alibaba Cloud access key", re.compile(r"\bLTAI[0-9A-Za-z]{12,}\b")),
    ("GitHub token", re.compile(r"\bgh[pousr]_[0-9A-Za-z]{20,}\b")),
    ("private key block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
]
SHORT_UUID_RE = re.compile(r"^[A-Za-z0-9]{22}$")
INTERNAL_APP_NAME_RE = re.compile(r"\b(?:flashcat|flashduty)\b", re.I)
SYNTHETIC_INT_ID_RE = re.compile(
    r"^(?:[1-9]0{5,}\d{1,4}|(\d)\1{11,}|1234567890\d*)$"
)
ENTITY_ID_FIELDS = {
    "account_id",
    "added_assignee_ids",
    "already_linked_person_ids",
    "assignee_id",
    "assignee_ids",
    "author_ids",
    "change_id",
    "channel_id",
    "channel_ids",
    "closer_id",
    "converted_by",
    "create_by",
    "created_by",
    "creator_id",
    "data_source_id",
    "group_id",
    "integration_id",
    "integration_ids",
    "member_id",
    "member_ids",
    "new_linked_person_ids",
    "no_contact_person_ids",
    "page_id",
    "person_id",
    "person_ids",
    "responder_id",
    "responder_ids",
    "schedule_id",
    "schedule_ids",
    "scope_id",
    "shared_by",
    "target_page_id",
    "team_id",
    "team_ids",
    "unmatched_person_ids",
    "update_by",
    "updated_by",
}


def is_real_looking_short_uuid(value: str) -> bool:
    """Return True when value looks like a generated 22-char base62 short UUID."""
    s = value.strip()
    if not SHORT_UUID_RE.match(s) or is_placeholder_secret(s):
        return False
    return (
        any(c.islower() for c in s)
        and any(c.isupper() for c in s)
        and any(c.isdigit() for c in s)
    )


def is_placeholder_int_id(value: int) -> bool:
    """Return True when a numeric entity ID is small or clearly synthetic."""
    if value < 100_000_000_000:
        return True
    return bool(SYNTHETIC_INT_ID_RE.match(str(value)))


def is_placeholder_secret(value: str) -> bool:
    """Return True when a credential-like string is clearly synthetic."""
    s = value.strip()
    if not s:
        return True
    if PLACEHOLDER_WORD_RE.search(s):
        return True
    if ALL_ZERO_OR_REPEAT_UUID_RE.match(s):
        return True
    if SEQUENTIAL_HEX_RE.match(s):
        return True
    alnum = re.sub(r"[^0-9A-Za-z]", "", s)
    if alnum and len(set(alnum.lower())) <= 1:
        return True
    return False


def _is_placeholder_slack_webhook(team_id: str, bot_id: str, secret: str) -> bool:
    if is_placeholder_secret(secret):
        return True
    # Slack's official docs example uses T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX.
    return bool(re.fullmatch(r"T0+", team_id) and re.fullmatch(r"B0+", bot_id))


def _check_string_for_secrets(text: str, file: str, where: str, rep):
    for label, rx in WEBHOOK_URL_CHECKS:
        for m in rx.finditer(text):
            if not is_placeholder_secret(m.group(1)):
                rep.add(
                    file,
                    "live-secret-or-webhook",
                    where,
                    f"contains real-looking {label} URL; use a synthetic placeholder",
                )
    for m in SLACK_WEBHOOK_RE.finditer(text):
        if not _is_placeholder_slack_webhook(m.group(1), m.group(2), m.group(3)):
            rep.add(
                file,
                "live-secret-or-webhook",
                where,
                "contains real-looking Slack webhook URL; use a synthetic placeholder",
            )
    for m in FLASHDUTY_KEY_QUERY_RE.finditer(text):
        if not is_placeholder_secret(m.group(1)):
            rep.add(
                file,
                "live-secret-or-webhook",
                where,
                "contains real-looking 32-35 char Flashduty key in URL query; use a synthetic placeholder",
            )
    for label, rx in CLOUD_OR_VCS_SECRET_CHECKS:
        if rx.search(text):
            rep.add(
                file,
                "live-secret-or-webhook",
                where,
                f"contains real-looking {label}; use a synthetic placeholder",
            )


def lint_secrets(node, file, rep, where="$"):
    """Walk the entire OpenAPI JSON tree and reject live webhooks or secrets."""
    if isinstance(node, dict):
        # Catch bare IM bot tokens inside {"type": "feishu", "settings": {"token": "..."}}
        bot_type = node.get("type")
        settings = node.get("settings")
        if (
            isinstance(bot_type, str)
            and bot_type.lower() in IM_BOT_TYPES
            and isinstance(settings, dict)
        ):
            tok = settings.get("token")
            if isinstance(tok, str) and tok.strip() and not tok.startswith("http"):
                if not is_placeholder_secret(tok):
                    rep.add(
                        file,
                        "live-secret-or-webhook",
                        f"{where}.settings.token",
                        f"contains real-looking {bot_type} bot token; use a synthetic placeholder",
                    )

        # Catch real-looking short-UUID IDs nested under {"application": {"id": "..."}}
        app_obj = node.get("application")
        if isinstance(app_obj, dict):
            app_id = app_obj.get("id")
            if isinstance(app_id, str) and is_real_looking_short_uuid(app_id):
                rep.add(
                    file,
                    "non-synthetic-example",
                    f"{where}.application.id",
                    "contains real-looking RUM application ID; use a synthetic placeholder such as 'example-app-id-001'",
                )

        for k, v in node.items():
            child_where = f"{where}.{k}"
            kl = k.lower()
            if isinstance(v, str):
                _check_string_for_secrets(v, file, child_where, rep)
                if kl == "verify_token" and not is_placeholder_secret(v):
                    rep.add(
                        file,
                        "live-secret-or-webhook",
                        child_where,
                        "contains real-looking verify_token; use a synthetic placeholder",
                    )
                elif (
                    kl in CREDENTIAL_FIELD_NAMES
                    or kl.endswith(CREDENTIAL_FIELD_SUFFIXES)
                ):
                    if FLASHDUTY_HEX_KEY_RE.match(v.strip()) and not is_placeholder_secret(v):
                        rep.add(
                            file,
                            "live-secret-or-webhook",
                            child_where,
                            f"contains real-looking 32-35 char key in {k!r}; use a synthetic placeholder",
                        )
                elif kl == "application_id" and is_real_looking_short_uuid(v):
                    rep.add(
                        file,
                        "non-synthetic-example",
                        child_where,
                        "contains real-looking RUM application ID; use a synthetic placeholder such as 'example-app-id-001'",
                    )
                elif kl == "application_name" and INTERNAL_APP_NAME_RE.search(v):
                    rep.add(
                        file,
                        "non-synthetic-example",
                        child_where,
                        "contains internal product/brand name in application_name; use a generic placeholder such as 'my-web-app'",
                    )
                elif kl in ENTITY_ID_FIELDS and v.strip().isdigit() and not is_placeholder_int_id(int(v.strip())):
                    rep.add(
                        file,
                        "non-synthetic-example",
                        child_where,
                        f"contains non-synthetic numeric ID in {k!r}; use a synthetic placeholder such as 1000000000001",
                    )
            elif isinstance(v, int) and not isinstance(v, bool):
                if kl in ENTITY_ID_FIELDS and not is_placeholder_int_id(v):
                    rep.add(
                        file,
                        "non-synthetic-example",
                        child_where,
                        f"contains non-synthetic numeric ID in {k!r}; use a synthetic placeholder such as 1000000000001",
                    )
            elif isinstance(v, list):
                if kl == "application_ids":
                    for i, item in enumerate(v):
                        if isinstance(item, str) and is_real_looking_short_uuid(item):
                            rep.add(
                                file,
                                "non-synthetic-example",
                                f"{child_where}[{i}]",
                                "contains real-looking RUM application ID; use a synthetic placeholder such as 'example-app-id-001'",
                            )
                elif kl in ENTITY_ID_FIELDS:
                    for i, item in enumerate(v):
                        if isinstance(item, int) and not isinstance(item, bool) and not is_placeholder_int_id(item):
                            rep.add(
                                file,
                                "non-synthetic-example",
                                f"{child_where}[{i}]",
                                f"contains non-synthetic numeric ID in {k!r}; use a synthetic placeholder such as 1000000000001",
                            )
                        elif isinstance(item, str) and item.strip().isdigit() and not is_placeholder_int_id(int(item.strip())):
                            rep.add(
                                file,
                                "non-synthetic-example",
                                f"{child_where}[{i}]",
                                f"contains non-synthetic numeric ID in {k!r}; use a synthetic placeholder such as 1000000000001",
                            )
                lint_secrets(v, file, rep, child_where)
            elif isinstance(v, dict):
                lint_secrets(v, file, rep, child_where)
    elif isinstance(node, list):
        for i, v in enumerate(node):
            child_where = f"{where}[{i}]"
            if isinstance(v, str):
                _check_string_for_secrets(v, file, child_where, rep)
            elif isinstance(v, (dict, list)):
                lint_secrets(v, file, rep, child_where)


def enum_is_well_known(values) -> bool:
    vals = {v for v in values if isinstance(v, str) and v}
    return any(vals <= s for s in WELL_KNOWN_ENUMS)


class Reporter:
    def __init__(self):
        self.violations = []

    def add(self, file, rule, where, detail):
        self.violations.append((file, rule, where, detail))

    def dump(self):
        by_rule = {}
        for f, rule, where, detail in self.violations:
            by_rule.setdefault(rule, []).append((f, where, detail))
        for rule, items in sorted(by_rule.items()):
            print(f"\n## {rule} ({len(items)})")
            for f, where, detail in items[:50]:
                print(f"  {f}: {where} — {detail}")
            if len(items) > 50:
                print(f"  ... and {len(items) - 50} more")
        print(f"\nTotal: {len(self.violations)} violation(s)")


def walk_properties(node, where, file, rep, seen):
    """Recursively check every property under a schema node."""
    if not isinstance(node, dict):
        return
    oid = id(node)
    if oid in seen:
        return
    seen.add(oid)

    for member in node.get("allOf", []):
        if isinstance(member, dict) and "$ref" not in member:
            walk_properties(member, where, file, rep, seen)

    if "allOf" not in node:
        undeclared = [r for r in node.get("required", []) if r not in node.get("properties", {})]
        if undeclared:
            rep.add(file, "required-undeclared", where, f"required names undeclared properties: {undeclared}")

    for name, prop in node.get("properties", {}).items():
        if not isinstance(prop, dict):
            continue
        pwhere = f"{where}.{name}"
        if "$ref" in prop:
            continue
        desc = prop.get("description")
        if not desc or not desc.strip():
            rep.add(file, "missing-description", pwhere, f"type={prop.get('type')}")
            desc = ""
        # epoch wording
        if prop.get("type") == "integer" and EPOCH_NAME_RE.search(name) \
                and not DURATION_HINT_RE.search(name):
            if not EPOCH_RE.search(desc):
                rep.add(file, "epoch-wording", pwhere,
                        "integer time field without Unix/epoch/timestamp wording")
        # enum values documented
        enum = prop.get("enum")
        if enum and prop.get("type") == "string" and desc and not enum_is_well_known(enum) \
                and not ENUM_EXEMPT_NAMES.match(name):
            missing = [v for v in enum if isinstance(v, str) and v and v not in desc]
            if missing:
                rep.add(file, "enum-undocumented", pwhere,
                        f"enum values not explained in description: {missing}")
        if enum and prop.get("type") == "integer":
            missing = [v for v in enum if str(v) not in desc]
            if missing:
                rep.add(file, "int-enum-undocumented", pwhere,
                        f"integer enum values not explained in description: {missing}")
        # recurse
        if prop.get("type") == "object" or "properties" in prop:
            walk_properties(prop, pwhere, file, rep, seen)
        items = prop.get("items")
        if isinstance(items, dict) and "$ref" not in items:
            walk_properties(items, pwhere + "[]", file, rep, seen)


def resolve(spec, node, depth=0):
    while isinstance(node, dict) and "$ref" in node and depth < 20:
        node = spec["components"]["schemas"].get(node["$ref"].split("/")[-1], {})
        depth += 1
    return node


def flatten(spec, schema):
    """Merge allOf members into one object schema (properties + required)."""
    s = resolve(spec, schema)
    if not isinstance(s, dict) or "allOf" not in s:
        return s
    merged = {"type": "object", "properties": {}, "required": []}
    for m in s["allOf"] + [{k: v for k, v in s.items() if k != "allOf"}]:
        m = flatten(spec, m)
        merged["properties"].update(m.get("properties", {}))
        merged["required"] += m.get("required", [])
        if m.get("additionalProperties"):
            merged["additionalProperties"] = m["additionalProperties"]
    return merged


def check_example(spec, schema, ex, file, where, rep, path="$", response=False, depth=0):
    s = flatten(spec, schema)
    if depth > 20 or not isinstance(s, dict) or "oneOf" in s or "anyOf" in s:
        return
    types = s.get("type")
    types = types if isinstance(types, list) else [types] if types else []
    if ex is None:
        if types and "null" not in types:
            rep.add(file, "example-mismatch", where, f"{path} is null but the schema is not nullable")
        return
    if "enum" in s and ex not in s["enum"]:
        rep.add(file, "example-mismatch", where, f"{path}={ex!r} is not an enum member")
    kind = next((t for t in types if t != "null"), "object" if "properties" in s else None)
    if kind == "object":
        if not isinstance(ex, dict):
            rep.add(file, "example-mismatch", where, f"{path} should be an object")
            return
        props, extra = s.get("properties", {}), s.get("additionalProperties")
        for k, v in ex.items():
            if k in props:
                check_example(spec, props[k], v, file, where, rep, f"{path}.{k}", response, depth + 1)
            elif isinstance(extra, dict):
                check_example(spec, extra, v, file, where, rep, f"{path}.{k}", response, depth + 1)
            elif props and not extra:
                rep.add(file, "example-mismatch", where, f"{path}.{k} is not declared in the schema")
        if response:
            for r in s.get("required", []):
                if r not in ex:
                    rep.add(file, "example-mismatch", where, f"{path}.{r} is required but missing")
    elif kind == "array":
        if not isinstance(ex, list):
            rep.add(file, "example-mismatch", where, f"{path} should be an array")
            return
        for i, v in enumerate(ex):
            check_example(spec, s.get("items", {}), v, file, where, rep, f"{path}[{i}]", response, depth + 1)
    elif kind in ("integer", "number", "string", "boolean"):
        ok = {"integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
              "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
              "string": lambda v: isinstance(v, str),
              "boolean": lambda v: isinstance(v, bool)}[kind](ex)
        if not ok:
            rep.add(file, "example-mismatch", where, f"{path}={ex!r} is not a {kind}")


ACCESS_VALUES = ("read", "write")


def lint_operations(spec, file, rep, access_seen):
    declared_tags = {tag["name"] for tag in spec.get("tags", [])}
    for path, pi in spec.get("paths", {}).items():
        if not isinstance(pi, dict):
            continue
        for method, op in pi.items():
            if not isinstance(op, dict):
                continue
            where = f"{method.upper()} {path}"
            for tag in op.get("tags", []):
                if tag not in declared_tags:
                    rep.add(file, "undeclared-tag", where, f"tag {tag!r} is not declared in tags")
            body = op.get("requestBody", {}).get("content", {}).get("application/json", {})
            if body and "example" not in body and "examples" not in body:
                rep.add(file, "missing-example", where, "request body has no example")
            if body.get("schema") and "example" in body:
                check_example(spec, body["schema"], body["example"], file, where + " request", rep)
            access = op.get("x-flashduty-access")
            if access not in ACCESS_VALUES:
                rep.add(file, "missing-access", where,
                        f"x-flashduty-access is {access!r}; want one of {ACCESS_VALUES}")
            else:
                prev = access_seen.setdefault(where, (access, file))
                if prev[0] != access:
                    rep.add(file, "access-mismatch", where,
                            f"{access!r} here but {prev[0]!r} in {prev[1]}")
            if "403" not in op.get("responses", {}):
                rep.add(file, "missing-403", where, "no 403 response")
            if len(op.get("description", "")) > MAX_OP_DESCRIPTION:
                rep.add(file, "description-too-long", where,
                        f"{len(op['description'])} chars; move detail into x-mint.content")
            ok = op.get("responses", {}).get("200", {})
            if "$ref" not in ok:
                content = ok.get("content", {}).get("application/json", {})
                # only JSON responses can carry a JSON example; binary/ndjson
                # downloads and empty 200s are exempt
                if content and "example" not in content and "examples" not in content:
                    rep.add(file, "missing-example", where, "200 response has no example")
                if content.get("schema") and "example" in content:
                    check_example(spec, content["schema"], content["example"], file,
                                  where + " response", rep, response=True)


def lint_refs(spec, node, file, rep, where="$"):
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str):
            target = spec
            for part in ref[2:].split("/") if ref.startswith("#/") else [None]:
                target = target.get(part) if isinstance(target, dict) and part else None
            if target is None:
                rep.add(file, "bad-ref", where, f"$ref {ref!r} does not resolve in this file")
        for k, v in node.items():
            lint_refs(spec, v, file, rep, f"{where}.{k}")
    elif isinstance(node, list):
        for i, v in enumerate(node):
            lint_refs(spec, v, file, rep, f"{where}[{i}]")


def lint_file(path, rep, access_seen):
    spec = json.load(open(path, encoding="utf-8"))
    file = path.name
    lint_secrets(spec, file, rep)
    lint_refs(spec, spec, file, rep)
    for name, schema in spec.get("components", {}).get("schemas", {}).items():
        walk_properties(schema, f"schema:{name}", file, rep, set())
    lint_operations(spec, file, rep, access_seen)


def main():
    files = sorted(ROOT.glob(SPEC_GLOB))
    if not files:
        print(f"no spec files matched {SPEC_GLOB} under {ROOT}", file=sys.stderr)
        return 2
    rep = Reporter()
    access_seen = {}
    for f in files:
        lint_file(f, rep, access_seen)
    if not rep.violations:
        print(f"OK: {len(files)} spec files, no violations")
        return 0
    rep.dump()
    if "--warn-only" in sys.argv:
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
