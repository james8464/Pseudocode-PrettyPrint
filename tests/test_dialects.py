"""Offline highlighting for the editor's conventions."""

import pytest

from pseudocode_prettyprint.constants import Colour
from pseudocode_prettyprint.dialects import DIALECTS
from pseudocode_prettyprint.highlight import highlight_tokens


@pytest.mark.parametrize(
    ("name", "keyword"),
    [
        ("Cambridge", "declare"),
        ("OCR", "endswitch"),
        ("AQA", "endsubroutine"),
        ("AP CSP", "rotate_left"),
        ("IB", "loop"),
        ("Structured English", "perform"),
    ],
)
def test_dialect_keywords(name: str, keyword: str) -> None:
    for label, dialect in DIALECTS.items():
        source = f'{keyword} "{keyword}" // {keyword}'
        tokens = dialect.parse(source).tokens
        styled = highlight_tokens(tokens, dialect=dialect)
        assert "".join(item.text for item in styled) == source
        assert styled[0].colour == (Colour.KEYWORD if label == name else Colour.BLACK)
        assert styled[2].colour == Colour.STRING
        assert styled[-1].colour == Colour.COMMENT


def test_large_aqa_document() -> None:
    dialect = DIALECTS["AQA"]
    source = "SUBROUTINE greet\n" + "greet # call\n" * 5000
    tokens = dialect.parse(source).tokens
    styled = highlight_tokens(tokens, dialect=dialect)
    assert "".join(item.text for item in styled) == source
    assert sum(item.colour == Colour.CALLABLE for item in styled) == 5001
    assert sum(item.colour == Colour.COMMENT for item in styled) == 5000
