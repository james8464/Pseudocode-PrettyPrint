"""Tests for provider requests and the source-preserving style boundary."""

import io
import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from pseudocode_prettyprint.ai import (
    PROVIDERS,
    ClassificationError,
    apply_classification,
    classify,
    flexible_tokens,
)
from pseudocode_prettyprint.constants import Colour
from pseudocode_prettyprint.rtf import render_rtf


class AIHighlightingTests(unittest.TestCase):
    def test_response_can_change_styles_but_not_source(self) -> None:
        source = "  repeatUntil ready\r\n  say 'hi' # π 😀\n"
        tokens = flexible_tokens(source)
        styles = apply_classification(
            tokens,
            {
                "repeatUntil": Colour.KEYWORD,
                "say": Colour.CALLABLE,
                "'hi'": Colour.BLACK,
            },
        )
        self.assertEqual("".join(item.text for item in styles), source)
        colours = {item.text: item.colour for item in styles}
        self.assertEqual(colours["repeatUntil"], Colour.KEYWORD)
        self.assertEqual(colours["say"], Colour.CALLABLE)
        self.assertEqual(colours["'hi'"], Colour.STRING)
        self.assertEqual(colours["# π 😀"], Colour.COMMENT)
        self.assertNotEqual(render_rtf(tokens), render_rtf(tokens, highlighted=styles))

    def test_each_provider_sends_source_and_filters_response(self) -> None:
        for provider, url in PROVIDERS.items():
            with self.subTest(provider=provider):
                reply = '{"LOOP_UNTIL":"keyword","ready":"#000000","injected":"member"}'
                if provider == "Anthropic":
                    response = {"content": [{"type": "text", "text": reply}]}
                else:
                    response = {"choices": [{"message": {"content": reply}}]}
                with patch("pseudocode_prettyprint.ai.build_opener") as build:
                    open_request = build.return_value.open
                    open_request.return_value = io.BytesIO(
                        json.dumps(response).encode()
                    )
                    result = classify(
                        provider, "test-model", "test-key", "LOOP_UNTIL ready"
                    )
                request = open_request.call_args.args[0]
                self.assertEqual(request.full_url, url)
                self.assertIn("LOOP_UNTIL ready", request.data.decode())
                self.assertNotIn("test-key", request.data.decode())
                if provider == "Anthropic":
                    self.assertEqual(request.get_header("X-api-key"), "test-key")
                else:
                    self.assertEqual(
                        request.get_header("Authorization"), "Bearer test-key"
                    )
                self.assertEqual(result, {"LOOP_UNTIL": Colour.KEYWORD})

    def test_provider_failure_hides_response_and_credentials(self) -> None:
        with patch("pseudocode_prettyprint.ai.build_opener") as build:
            build.return_value.open.side_effect = HTTPError(
                PROVIDERS["OpenAI"], 401, "private response", {}, None
            )
            with self.assertRaisesRegex(ClassificationError, "^The provider rejected"):
                classify("OpenAI", "test-model", "test-key", "PRINT 1")

    def test_key_with_line_break_is_rejected_before_network_call(self) -> None:
        with (
            patch("pseudocode_prettyprint.ai.build_opener") as build,
            self.assertRaises(ClassificationError),
        ):
            classify("OpenAI", "test-model", "invalid\nkey", "PRINT 1")
        build.assert_not_called()
